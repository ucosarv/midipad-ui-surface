/**
 * Novation Launchpad Mk3 世代（Launchpad X / Launchpad Mini Mk3 等）共通の基底ドライバ
 * Programmer Mode 切替、SysEx 一括 LED 更新、座標 ⇄ ノート変換を共通実装します。
 */

import type { MidiOutputPort } from "../transport/midi_transport.ts";
import type {
  DriverCapabilities,
  GridSize,
  PadCoord,
  PadEvent,
  PadLedChange,
} from "../types.ts";
import type { DriverDisposeOptions, PadDeviceDriver } from "./driver.ts";
import { LAUNCHPAD_PALETTE } from "./palette.ts";

/** Novation 共通 SysEx プレフィックス: F0 00 20 29 02 */
const NOVATION_SYSEX_PREFIX = [0xf0, 0x00, 0x20, 0x29, 0x02] as const;

/** SysEx コマンド ID */
const CMD_LED_LIGHTING = 0x03;
const CMD_PROGRAMMER_MODE = 0x0e;

/** LED Lighting SysEx のタイプ指定 */
const LED_TYPE_STATIC = 0x00;
const LED_TYPE_FLASHING = 0x01;
const LED_TYPE_PULSING = 0x02;

/**
 * 左下原点 (0..7, 0..7) を Launchpad Programmer Mode のノート番号 (11..88) へ変換する
 */
export function coordToProgrammerNote(x: number, y: number): number {
  if (x < 0 || x > 7 || y < 0 || y > 7) {
    throw new RangeError(
      `Launchpad Programmer Mode の座標範囲外です: (${x}, ${y})`,
    );
  }
  return (y + 1) * 10 + (x + 1);
}

/**
 * Launchpad Programmer Mode のノート番号 (11..88) を左下原点 (0..7, 0..7) へ変換する
 * 8×8 グリッド以外の番号（周辺ボタン等）は null を返します。
 */
export function programmerNoteToCoord(note: number): PadCoord | null {
  if (note < 11 || note > 88) return null;
  const x = (note % 10) - 1;
  const y = Math.floor(note / 10) - 1;
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  return { x, y };
}

/** Launchpad X / Mini Mk3 共通の基底クラス */
export abstract class NovationMk3DriverBase implements PadDeviceDriver {
  abstract readonly id: string;
  abstract readonly name: string;
  /** 機種ごとの SysEx モデル ID（X: 0x0C, Mini Mk3: 0x0D） */
  protected abstract readonly modelId: number;

  readonly gridSize: GridSize = Object.freeze({ width: 8, height: 8 });
  readonly capabilities: DriverCapabilities = Object.freeze({
    hardwareFlash: true,
    hardwarePulse: true,
    bulkSysExLed: true,
  });

  /** SysEx メッセージを組み立てる */
  protected buildSysEx(
    command: number,
    payload: readonly number[],
  ): Uint8Array {
    const message = new Uint8Array(
      NOVATION_SYSEX_PREFIX.length + 2 + payload.length + 1,
    );
    message.set(NOVATION_SYSEX_PREFIX, 0);
    message[5] = this.modelId;
    message[6] = command;
    message.set(payload, 7);
    message[message.length - 1] = 0xf7;
    return message;
  }

  initialize(output: MidiOutputPort): void {
    // Programmer Mode を有効化（0x0E, 0x01）
    output.send(this.buildSysEx(CMD_PROGRAMMER_MODE, [0x01]));
  }

  dispose(output: MidiOutputPort, options: DriverDisposeOptions): void {
    if (options.restoreMode) {
      // Live / Standalone Mode へ復帰（0x0E, 0x00）
      output.send(this.buildSysEx(CMD_PROGRAMMER_MODE, [0x00]));
    }
  }

  render(output: MidiOutputPort, changes: readonly PadLedChange[]): void {
    if (changes.length === 0) return;

    // 複数パッドの更新を 1 つの LED Lighting SysEx メッセージにまとめて送信する
    const payload: number[] = [];
    for (const change of changes) {
      const note = coordToProgrammerNote(change.x, change.y);
      const { color, mode, flashColor } = change.state;
      const colorIdx = LAUNCHPAD_PALETTE[color];

      if (mode === "flash") {
        const flashIdx = LAUNCHPAD_PALETTE[flashColor];
        // Novation 仕様: Flashing は [0x01, index, colourB, colourA]
        payload.push(LED_TYPE_FLASHING, note, flashIdx, colorIdx);
      } else if (mode === "pulse") {
        payload.push(LED_TYPE_PULSING, note, colorIdx);
      } else {
        payload.push(LED_TYPE_STATIC, note, colorIdx);
      }
    }

    output.send(this.buildSysEx(CMD_LED_LIGHTING, payload));
  }

  parseIncoming(data: Uint8Array, timestamp: number): PadEvent | null {
    if (data.length < 3) return null;
    const status = data[0]! & 0xf0;
    const note = data[1]!;
    const velocity = data[2]!;

    if (status !== 0x90 && status !== 0x80) return null;

    const coord = programmerNoteToCoord(note);
    if (!coord) return null;

    // Note On with velocity 0 は MIDI 慣習に従い離鍵として扱う
    const pressed = status === 0x90 && velocity > 0;
    return {
      x: coord.x,
      y: coord.y,
      pressed,
      velocity: pressed ? velocity : 0,
      timestamp,
    };
  }
}
