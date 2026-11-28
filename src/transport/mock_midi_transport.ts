/**
 * ユニットテストおよびオフライン開発用のインメモリ MIDI トランスポート
 * 送信された全メッセージの記録・検証と、ハードウェアからの受信シミュレーションを行います。
 */

import type {
  MidiInputPort,
  MidiMessageHandler,
  MidiOutputPort,
  MidiPortInfo,
  MidiTransport,
} from "./midi_transport.ts";

/** MockMidiTransport の生成オプション */
export interface MockMidiTransportOptions {
  readonly inputName?: string;
  readonly outputName?: string;
  readonly manufacturer?: string;
  readonly sysexEnabled?: boolean;
  /** ホストから送信されたメッセージに対して擬似応答を返すフック（Device Inquiry テスト用） */
  readonly onSend?: (
    data: Uint8Array,
    emitIncoming: (reply: readonly number[] | Uint8Array) => void,
  ) => void;
}

/** テスト用のモック MIDI トランスポート */
export class MockMidiTransport implements MidiTransport {
  readonly input: MidiInputPort;
  readonly output: MidiOutputPort;
  readonly sysexEnabled: boolean;

  /** ホストからデバイスへ送信された全 MIDI メッセージ履歴 */
  readonly sentMessages: Uint8Array[] = [];
  /** close() が呼ばれたかどうか */
  closed = false;

  readonly #listeners = new Set<MidiMessageHandler>();
  readonly #onSend?: MockMidiTransportOptions["onSend"];

  constructor(options: MockMidiTransportOptions = {}) {
    this.sysexEnabled = options.sysexEnabled ?? true;
    this.#onSend = options.onSend;

    const inputInfo: MidiPortInfo = {
      id: "mock-in-1",
      name: options.inputName ?? "Mock MIDI Input",
      manufacturer: options.manufacturer ?? "Mock",
    };
    const outputInfo: MidiPortInfo = {
      id: "mock-out-1",
      name: options.outputName ?? "Mock MIDI Output",
      manufacturer: options.manufacturer ?? "Mock",
    };

    this.input = {
      info: inputInfo,
      onMessage: (handler) => {
        this.#listeners.add(handler);
        return () => {
          this.#listeners.delete(handler);
        };
      },
    };

    this.output = {
      info: outputInfo,
      send: (data) => {
        const copy = data instanceof Uint8Array
          ? new Uint8Array(data)
          : Uint8Array.from(data);
        this.sentMessages.push(copy);
        if (this.#onSend) {
          this.#onSend(copy, (reply) => this.emitIncoming(reply));
        }
      },
    };
  }

  /** デバイスからホストへの MIDI 受信をシミュレートする */
  emitIncoming(
    data: readonly number[] | Uint8Array,
    timestamp = 0,
  ): void {
    const bytes = data instanceof Uint8Array
      ? new Uint8Array(data)
      : Uint8Array.from(data);
    for (const listener of this.#listeners) {
      listener(bytes, timestamp);
    }
  }

  /** 送信履歴をクリアする */
  clearSent(): void {
    this.sentMessages.length = 0;
  }

  close(): void {
    this.closed = true;
    this.#listeners.clear();
  }
}
