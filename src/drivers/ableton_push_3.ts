/**
 * Ableton Push 3 ドライバ（8×8、左下原点、User Mode）
 * - パッド配置: 左下 (0, 0) = Note 36、右へ +1、上へ +8（36〜99 の横連番）
 * - モード切替: Ableton SysEx (F0 00 21 1D 01 01 0A <mode> F7)
 *   - 0x01: User Mode / 0x00: Live Mode
 * - LED 制御: Note On (Ch 1, Velocity = PUSH_PALETTE[color])
 * - 点滅 (Flash / Pulse): MIDI Clock 未接続環境でも確実に動作するよう
 *   ソフトウェア点滅エミュレーションを使用します。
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
import { PUSH_PALETTE } from "./palette.ts";

/** Ableton Push User Mode 切替 SysEx */
const PUSH_ENTER_USER_MODE = Uint8Array.from([
  0xf0,
  0x00,
  0x21,
  0x1d,
  0x01,
  0x01,
  0x0a,
  0x01,
  0xf7,
]);

/** Ableton Push Live Mode 復帰 SysEx */
const PUSH_ENTER_LIVE_MODE = Uint8Array.from([
  0xf0,
  0x00,
  0x21,
  0x1d,
  0x01,
  0x01,
  0x0a,
  0x00,
  0xf7,
]);

/** Ableton Push 3 ドライバの設定オプション */
export interface AbletonPush3DriverOptions {
  /** 初期化時に User Mode 切替 SysEx を送信するか（デフォルト: true） */
  readonly sendModeSwitchSysEx?: boolean;
  /** LED 出力 MIDI チャンネル（0〜15、デフォルト: 0 = Ch 1） */
  readonly outputChannel?: number;
}

/**
 * 左下原点 (0..7, 0..7) を Ableton Push のパッドノート番号 (36..99) へ変換する
 */
export function coordToPushNote(x: number, y: number): number {
  if (x < 0 || x > 7 || y < 0 || y > 7) {
    throw new RangeError(`Ableton Push の座標範囲外です: (${x}, ${y})`);
  }
  return 36 + y * 8 + x;
}

/**
 * Ableton Push のパッドノート番号 (36..99) を左下原点 (0..7, 0..7) へ変換する
 */
export function pushNoteToCoord(note: number): PadCoord | null {
  if (note < 36 || note > 99) return null;
  const offset = note - 36;
  return {
    x: offset % 8,
    y: Math.floor(offset / 8),
  };
}

/** Ableton Push 3（8×8）ドライバ */
export class AbletonPush3Driver implements PadDeviceDriver {
  readonly id = "ableton-push-3";
  readonly name = "Ableton Push 3";
  readonly gridSize: GridSize = Object.freeze({ width: 8, height: 8 });
  readonly capabilities: DriverCapabilities = Object.freeze({
    hardwareFlash: false,
    hardwarePulse: false,
    bulkSysExLed: false,
  });

  readonly #sendModeSwitchSysEx: boolean;
  readonly #outputChannel: number;

  constructor(options: AbletonPush3DriverOptions = {}) {
    this.#sendModeSwitchSysEx = options.sendModeSwitchSysEx ?? true;
    const ch = options.outputChannel ?? 0;
    if (ch < 0 || ch > 15) {
      throw new RangeError(
        `outputChannel は 0〜15 の範囲で指定してください: ${ch}`,
      );
    }
    this.#outputChannel = ch;
  }

  initialize(output: MidiOutputPort): void {
    if (this.#sendModeSwitchSysEx) {
      output.send(PUSH_ENTER_USER_MODE);
    }
  }

  dispose(output: MidiOutputPort, options: DriverDisposeOptions): void {
    if (this.#sendModeSwitchSysEx && options.restoreMode) {
      output.send(PUSH_ENTER_LIVE_MODE);
    }
  }

  render(output: MidiOutputPort, changes: readonly PadLedChange[]): void {
    const status = 0x90 | this.#outputChannel;
    for (const change of changes) {
      const note = coordToPushNote(change.x, change.y);
      const colorIdx = PUSH_PALETTE[change.state.color];
      output.send([status, note, colorIdx]);
    }
  }

  parseIncoming(data: Uint8Array, timestamp: number): PadEvent | null {
    if (data.length < 3) return null;
    const status = data[0]! & 0xf0;
    const note = data[1]!;
    const velocity = data[2]!;

    if (status !== 0x90 && status !== 0x80) return null;

    const coord = pushNoteToCoord(note);
    if (!coord) return null;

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
