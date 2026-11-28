/**
 * ドラムラック配列フォールバックドライバ
 * Ableton 64パッド標準（4×4 の 4象限分割：ノート 36〜99）に対応します。
 * Launchpad X のファクトリーカスタムモード 3 や、SysEx が使えない環境での
 * 汎用フォールバックとして動作します。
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

/** DrumRackFallbackDriver の設定オプション */
export interface DrumRackDriverOptions {
  /** LED 出力に使用する MIDI チャンネル（0〜15、デフォルト: 0 = Ch 1） */
  readonly outputChannel?: number;
  /** 入力を受け付ける MIDI チャンネル（0〜15。省略時は全チャンネルを受け入れ） */
  readonly inputChannel?: number;
}

/**
 * 左下原点 (0..7, 0..7) を Ableton 64パッド ドラムラック配列のノート番号 (36..99) へ変換する
 * - 左下 (x:0..3, y:0..3) -> 36..51
 * - 左上 (x:0..3, y:4..7) -> 52..67
 * - 右下 (x:4..7, y:0..3) -> 68..83
 * - 右上 (x:4..7, y:4..7) -> 84..99
 */
export function coordToDrumRackNote(x: number, y: number): number {
  if (x < 0 || x > 7 || y < 0 || y > 7) {
    throw new RangeError(
      `ドラムラック配列の座標範囲外です: (${x}, ${y})`,
    );
  }
  const rightHalf = x >= 4 ? 1 : 0;
  const topHalf = y >= 4 ? 1 : 0;
  const quadrant = rightHalf * 2 + topHalf; // 0:左下, 1:左上, 2:右下, 3:右上
  const localX = x % 4;
  const localY = y % 4;
  return 36 + quadrant * 16 + localY * 4 + localX;
}

/**
 * Ableton 64パッド ドラムラック配列のノート番号 (36..99) を左下原点 (0..7, 0..7) へ変換する
 * 範囲外のノート番号は null を返します。
 */
export function drumRackNoteToCoord(note: number): PadCoord | null {
  if (note < 36 || note > 99) return null;
  const offset = note - 36;
  const quadrant = Math.floor(offset / 16); // 0:左下, 1:左上, 2:右下, 3:右上
  const localIndex = offset % 16;
  const localX = localIndex % 4;
  const localY = Math.floor(localIndex / 4);
  const x = (quadrant >= 2 ? 4 : 0) + localX;
  const y = (quadrant % 2 === 1 ? 4 : 0) + localY;
  return { x, y };
}

/** ドラムラック配列（Note On / Off ベース）フォールバックドライバ */
export class DrumRackFallbackDriver implements PadDeviceDriver {
  readonly id = "drum-rack";
  readonly name = "Drum Rack 64-Pad Fallback";
  readonly gridSize: GridSize = Object.freeze({ width: 8, height: 8 });
  readonly capabilities: DriverCapabilities = Object.freeze({
    hardwareFlash: false,
    hardwarePulse: false,
    bulkSysExLed: false,
  });

  readonly #outputChannel: number;
  readonly #inputChannel?: number;

  constructor(options: DrumRackDriverOptions = {}) {
    const outCh = options.outputChannel ?? 0;
    if (outCh < 0 || outCh > 15) {
      throw new RangeError(
        `outputChannel は 0〜15 の範囲で指定してください: ${outCh}`,
      );
    }
    if (
      options.inputChannel !== undefined &&
      (options.inputChannel < 0 || options.inputChannel > 15)
    ) {
      throw new RangeError(
        `inputChannel は 0〜15 の範囲で指定してください: ${options.inputChannel}`,
      );
    }
    this.#outputChannel = outCh;
    this.#inputChannel = options.inputChannel;
  }

  initialize(_output: MidiOutputPort): void {
    // Note On / Off のみで動作するため SysEx 初期化は不要
  }

  dispose(_output: MidiOutputPort, _options: DriverDisposeOptions): void {
    // モード切替を行っていないため復帰処理は不要（LED 消灯は PadSurface 側で実施）
  }

  render(output: MidiOutputPort, changes: readonly PadLedChange[]): void {
    const status = 0x90 | this.#outputChannel;
    for (const change of changes) {
      const note = coordToDrumRackNote(change.x, change.y);
      const velocity = LAUNCHPAD_PALETTE[change.state.color];
      output.send([status, note, velocity]);
    }
  }

  parseIncoming(data: Uint8Array, timestamp: number): PadEvent | null {
    if (data.length < 3) return null;
    const status = data[0]! & 0xf0;
    const channel = data[0]! & 0x0f;
    const note = data[1]!;
    const velocity = data[2]!;

    if (status !== 0x90 && status !== 0x80) return null;
    if (this.#inputChannel !== undefined && channel !== this.#inputChannel) {
      return null;
    }

    const coord = drumRackNoteToCoord(note);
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
