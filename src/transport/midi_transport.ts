/**
 * ランタイム非依存の MIDI トランスポート抽象インターフェース
 * ブラウザの Web MIDI API、テスト用モック、将来の Deno ネイティブ MIDI を共通の型で扱います。
 */

/** MIDI 受信時のコールバック */
export type MidiMessageHandler = (data: Uint8Array, timestamp: number) => void;

/** MIDI ポートのメタ情報 */
export interface MidiPortInfo {
  readonly id: string;
  readonly name: string;
  readonly manufacturer?: string;
}

/** MIDI 入力ポート抽象 */
export interface MidiInputPort {
  readonly info: MidiPortInfo;
  /** MIDI メッセージ受信リスナーを登録し、解除関数を返す */
  onMessage(handler: MidiMessageHandler): () => void;
  /** ポートを閉じる（必要な場合） */
  close?(): Promise<void> | void;
}

/** MIDI 出力ポート抽象 */
export interface MidiOutputPort {
  readonly info: MidiPortInfo;
  /** 生の MIDI バイト列（Note On/Off, CC, SysEx 等）を送信する */
  send(data: Uint8Array | readonly number[]): void;
  /** ポートを閉じる（必要な場合） */
  close?(): Promise<void> | void;
}

/** MIDI 入出力ペアと SysEx 利用可否をまとめたトランスポート抽象 */
export interface MidiTransport {
  readonly input: MidiInputPort;
  readonly output: MidiOutputPort;
  /** このトランスポートで SysEx 送受信が可能かどうか */
  readonly sysexEnabled: boolean;
  /** トランスポート全体をクローズする */
  close?(): Promise<void> | void;
}
