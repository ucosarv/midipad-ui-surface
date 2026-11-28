/**
 * 64パッド抽象化レイヤーのコア型定義
 * 座標系は左下を原点 (0, 0) とし、右方向を +x、上方向を +y とします。
 */

/** グリッド上の座標（左下原点） */
export interface PadCoord {
  /** 列インデックス（0 〜 width - 1、左から右） */
  readonly x: number;
  /** 行インデックス（0 〜 height - 1、下から上） */
  readonly y: number;
}

/** グリッドサイズ（将来的な LinnStrument 等への拡張を見据えた可変サイズ） */
export interface GridSize {
  readonly width: number;
  readonly height: number;
}

/**
 * LinnStrument（11色固定）と Launchpad（128色パレット）の間で
 * 安全に 1 対 1 対応するミニマム共通カラーパレット
 */
export const PAD_COLORS = [
  "off",
  "white",
  "red",
  "orange",
  "yellow",
  "lime",
  "green",
  "cyan",
  "blue",
  "magenta",
  "pink",
] as const;

/** 共通パレットカラー型 */
export type PadColor = (typeof PAD_COLORS)[number];

/** LED の点灯モード */
export type PadLedMode = "static" | "flash" | "pulse";

/** 正規化された LED 状態 */
export interface PadLedState {
  readonly color: PadColor;
  readonly mode: PadLedMode;
  /** mode === "flash" 時に交互点灯する第2色（static / pulse 時は "off"） */
  readonly flashColor: PadColor;
}

/** setPad 等に渡すことができる入力形式（色名だけの短縮指定も許可） */
export type PadLedInput =
  | PadColor
  | {
    readonly color: PadColor;
    readonly mode?: PadLedMode;
    readonly flashColor?: PadColor;
  };

/** 差分描画時にドライバへ渡される 1 パッド分の変更データ */
export interface PadLedChange {
  readonly x: number;
  readonly y: number;
  readonly state: PadLedState;
}

/** パッド押下・離鍵イベント */
export interface PadEvent {
  readonly x: number;
  readonly y: number;
  /** true: 押下 (Note On), false: 離鍵 (Note Off / Velocity 0) */
  readonly pressed: boolean;
  /** ベロシティ（0〜127） */
  readonly velocity: number;
  /** イベント発生時刻（ミリ秒） */
  readonly timestamp: number;
}

/** パッドイベントの購読コールバック */
export type PadEventListener = (event: PadEvent) => void;

/** 各デバイスドライバがハードウェア側で対応している機能一覧 */
export interface DriverCapabilities {
  /** ハードウェアによるフラッシュ（2色交互点滅）対応 */
  readonly hardwareFlash: boolean;
  /** ハードウェアによるパルス（明滅）対応 */
  readonly hardwarePulse: boolean;
  /** SysEx による一括 LED 更新対応 */
  readonly bulkSysExLed: boolean;
}

/** 組み込みドライバの識別子 */
export type BuiltinDriverId =
  | "launchpad-x"
  | "launchpad-mini-mk3"
  | "launchpad-pro-mk3"
  | "linnstrument-128"
  | "linnstrument-200"
  | "ableton-push-3"
  | "drum-rack";

/** 入力値を正規化された PadLedState へ変換する */
export function normalizeLedState(input: PadLedInput): PadLedState {
  if (typeof input === "string") {
    return { color: input, mode: "static", flashColor: "off" };
  }
  const mode: PadLedMode = input.mode ?? "static";
  const flashColor: PadColor = mode === "flash"
    ? (input.flashColor ?? "off")
    : "off";
  // 消灯の static / pulse は完全に off として正規化する
  if (input.color === "off" && mode !== "flash") {
    return { color: "off", mode: "static", flashColor: "off" };
  }
  return {
    color: input.color,
    mode,
    flashColor,
  };
}

/** 2つの PadLedState が等しいかどうかを判定する */
export function ledStatesEqual(a: PadLedState, b: PadLedState): boolean {
  return a.color === b.color &&
    a.mode === b.mode &&
    a.flashColor === b.flashColor;
}

/** デフォルトの消灯状態 */
export const OFF_LED_STATE: PadLedState = Object.freeze({
  color: "off",
  mode: "static",
  flashColor: "off",
});
