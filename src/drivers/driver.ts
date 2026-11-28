/**
 * 機種別デバイスドライバの共通インターフェース
 * 新しいコントローラー（Launchpad Pro Mk3, LinnStrument, Push 3 等）は
 * このインターフェースを実装するだけで PadSurface に組み込めます。
 */

import type { MidiOutputPort } from "../transport/midi_transport.ts";
import type {
  DriverCapabilities,
  GridSize,
  PadEvent,
  PadLedChange,
} from "../types.ts";

/** ドライバ終了時のクリーンアップオプション */
export interface DriverDisposeOptions {
  /** Programmer Mode 等の独自モードから通常モードへ復帰するか（デフォルト: true） */
  readonly restoreMode: boolean;
}

/** すべてのパッドコントローラードライバが実装するインターフェース */
export interface PadDeviceDriver {
  /** ドライバの一意な識別子（例: "launchpad-x"） */
  readonly id: string;
  /** 人間が読めるデバイス名（例: "Novation Launchpad X"） */
  readonly name: string;
  /** このドライバが扱うグリッドサイズ */
  readonly gridSize: GridSize;
  /** ハードウェア対応機能（点滅や一括 SysEx の有無） */
  readonly capabilities: DriverCapabilities;

  /** 接続時の初期化処理（Programmer Mode 切替など） */
  initialize(output: MidiOutputPort): Promise<void> | void;

  /** 終了時のクリーンアップ処理（通常モード復帰など） */
  dispose(
    output: MidiOutputPort,
    options: DriverDisposeOptions,
  ): Promise<void> | void;

  /** 変更のあったパッド群の LED 状態をデバイスへ送信する */
  render(output: MidiOutputPort, changes: readonly PadLedChange[]): void;

  /** 受信した生 MIDI メッセージを PadEvent へ変換する（対象外なら null） */
  parseIncoming(data: Uint8Array, timestamp: number): PadEvent | null;
}
