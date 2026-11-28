/**
 * Roger Linn Design LinnStrument シリーズ（128 / 200）共通の基底ドライバ
 * - LED 制御: MIDI CC 20 (Column: 1..width), CC 21 (Row: 0..7), CC 22 (Color: 0..11)
 * - パッド入力: Channel Per Row モード（正順・逆順両対応）で座標を一意に逆算します。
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
import { LINNSTRUMENT_PALETTE } from "./palette.ts";

/** LinnStrument LED 制御用 CC 番号 */
const CC_COLUMN = 20;
const CC_ROW = 21;
const CC_COLOR = 22;

/** デフォルト Note Lights 設定へ復帰させる CC 22 値 */
const COLOR_DEFAULT_SETTING = 0;

/** LinnStrument の座標キャリブレーション設定 */
export interface LinnStrumentCalibration {
  /** 左下パッド (0, 0) の MIDI ノート番号（デフォルト: 30 = F#1） */
  readonly bottomLeftNote: number;
  /** 行ごとの半音オフセット（デフォルト: 5 = 完全4度） */
  readonly rowOffset: number;
  /** Row 0 に対応する MIDI チャンネル（0〜15、デフォルト: 0 = Ch 1） */
  readonly baseChannel: number;
  /** 行が 1 つ上がるごとのチャンネル増減（1: 正順 Ch1→Ch8, -1: 逆順 Ch8→Ch1、デフォルト: 1） */
  readonly channelStep: 1 | -1;
}

/** LinnStrument ドライバの設定オプション */
export interface LinnStrumentDriverOptions
  extends Partial<LinnStrumentCalibration> {
  /** LED 制御 CC を送信する MIDI チャンネル（0〜15、デフォルト: 0 = Ch 1） */
  readonly ledChannel?: number;
}

/**
 * LinnStrument（Channel Per Row）のチャンネル・ノート番号から左下原点座標へ変換する
 */
export function linnstrumentNoteToCoord(
  channel: number,
  note: number,
  bottomLeftNote = 30,
  rowOffset = 5,
  width = 16,
  height = 8,
  baseChannel = 0,
  channelStep: 1 | -1 = 1,
): PadCoord | null {
  const y = channelStep === 1 ? channel - baseChannel : baseChannel - channel;
  if (y < 0 || y >= height) return null;
  const x = note - (bottomLeftNote + y * rowOffset);
  if (x < 0 || x >= width) return null;
  return { x, y };
}

/** LinnStrument 128 (16×8) / LinnStrument 200 (25×8) 共通基底クラス */
export abstract class LinnStrumentDriverBase implements PadDeviceDriver {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly gridSize: GridSize;

  readonly capabilities: DriverCapabilities = Object.freeze({
    hardwareFlash: false,
    hardwarePulse: false,
    bulkSysExLed: false,
  });

  #bottomLeftNote: number;
  #rowOffset: number;
  #baseChannel: number;
  #channelStep: 1 | -1;
  readonly #ledChannel: number;

  constructor(options: LinnStrumentDriverOptions = {}) {
    this.#bottomLeftNote = options.bottomLeftNote ?? 30;
    this.#rowOffset = options.rowOffset ?? 5;
    this.#baseChannel = options.baseChannel ?? 0;
    this.#channelStep = options.channelStep ?? 1;
    const ch = options.ledChannel ?? 0;
    if (ch < 0 || ch > 15) {
      throw new RangeError(
        `ledChannel は 0〜15 の範囲で指定してください: ${ch}`,
      );
    }
    this.#ledChannel = ch;
  }

  /** 現在の座標キャリブレーション設定を取得する */
  getCalibration(): LinnStrumentCalibration {
    return {
      bottomLeftNote: this.#bottomLeftNote,
      rowOffset: this.#rowOffset,
      baseChannel: this.#baseChannel,
      channelStep: this.#channelStep,
    };
  }

  /** 座標キャリブレーション設定を動的に更新する */
  setCalibration(calibration: Partial<LinnStrumentCalibration>): void {
    if (calibration.bottomLeftNote !== undefined) {
      this.#bottomLeftNote = calibration.bottomLeftNote;
    }
    if (calibration.rowOffset !== undefined) {
      this.#rowOffset = calibration.rowOffset;
    }
    if (calibration.baseChannel !== undefined) {
      this.#baseChannel = calibration.baseChannel;
    }
    if (calibration.channelStep !== undefined) {
      this.#channelStep = calibration.channelStep;
    }
  }

  initialize(_output: MidiOutputPort): void {
    // 接続直後の全消灯は PadSurface.connect の clearOnConnect で実施される
  }

  dispose(output: MidiOutputPort, options: DriverDisposeOptions): void {
    if (!options.restoreMode) return;
    // CC 22 = 0 を全セルへ送信し、LinnStrument 本体の Note Lights 設定へ復帰させる
    const status = 0xb0 | this.#ledChannel;
    for (let y = 0; y < this.gridSize.height; y++) {
      for (let x = 0; x < this.gridSize.width; x++) {
        output.send([status, CC_COLUMN, x + 1]);
        output.send([status, CC_ROW, y]);
        output.send([status, CC_COLOR, COLOR_DEFAULT_SETTING]);
      }
    }
  }

  render(output: MidiOutputPort, changes: readonly PadLedChange[]): void {
    const status = 0xb0 | this.#ledChannel;
    for (const change of changes) {
      const col = change.x + 1; // プレイ領域左端は Column 1
      const row = change.y; // 下端は Row 0
      const colorCode = LINNSTRUMENT_PALETTE[change.state.color];
      output.send([status, CC_COLUMN, col]);
      output.send([status, CC_ROW, row]);
      output.send([status, CC_COLOR, colorCode]);
    }
  }

  parseIncoming(data: Uint8Array, timestamp: number): PadEvent | null {
    if (data.length < 3) return null;
    const status = data[0]! & 0xf0;
    const channel = data[0]! & 0x0f;
    const note = data[1]!;
    const velocity = data[2]!;

    if (status !== 0x90 && status !== 0x80) return null;

    const coord = linnstrumentNoteToCoord(
      channel,
      note,
      this.#bottomLeftNote,
      this.#rowOffset,
      this.gridSize.width,
      this.gridSize.height,
      this.#baseChannel,
      this.#channelStep,
    );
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
