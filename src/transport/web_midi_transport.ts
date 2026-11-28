/**
 * ブラウザの Web MIDI API を MidiTransport へ適合させるアダプタ
 * Deno 環境でも DOM 型定義に依存せず型チェックできるよう、最小限の構造的型を定義しています。
 */

import type {
  MidiInputPort,
  MidiMessageHandler,
  MidiOutputPort,
  MidiPortInfo,
  MidiTransport,
} from "./midi_transport.ts";

/** Web MIDI API の MIDIMessageEvent 相当の最小構造型 */
export interface WebMidiMessageEventLike {
  readonly data: Uint8Array | null;
  readonly timeStamp?: number;
}

/** Web MIDI API の MIDIInput 相当の最小構造型 */
export interface WebMidiInputLike {
  readonly id: string;
  readonly name?: string | null;
  readonly manufacturer?: string | null;
  addEventListener(
    type: "midimessage",
    listener: (event: WebMidiMessageEventLike) => void,
  ): void;
  removeEventListener(
    type: "midimessage",
    listener: (event: WebMidiMessageEventLike) => void,
  ): void;
  open?(): Promise<unknown>;
  close?(): Promise<unknown>;
}

/** Web MIDI API の MIDIOutput 相当の最小構造型 */
export interface WebMidiOutputLike {
  readonly id: string;
  readonly name?: string | null;
  readonly manufacturer?: string | null;
  send(data: Iterable<number> | Uint8Array): void;
  open?(): Promise<unknown>;
  close?(): Promise<unknown>;
}

/** Web MIDI API の MIDIAccess 相当の最小構造型 */
export interface WebMidiAccessLike {
  readonly inputs: ReadonlyMap<string, WebMidiInputLike>;
  readonly outputs: ReadonlyMap<string, WebMidiOutputLike>;
  readonly sysexEnabled: boolean;
}

/** Web MIDI 接続時のオプション */
export interface WebMidiConnectOptions {
  /** 入力ポート名の部分一致フィルタまたは選択関数 */
  readonly inputFilter?: string | RegExp | ((port: MidiPortInfo) => boolean);
  /** 出力ポート名の部分一致フィルタまたは選択関数 */
  readonly outputFilter?: string | RegExp | ((port: MidiPortInfo) => boolean);
  /** SysEx 権限を要求するか（デフォルト: true。拒否時は sysex: false で再試行） */
  readonly requestSysEx?: boolean;
}

/** Web MIDI Input を MidiInputPort にラップする */
export class WebMidiInputAdapter implements MidiInputPort {
  readonly info: MidiPortInfo;
  readonly #port: WebMidiInputLike;

  constructor(port: WebMidiInputLike) {
    this.#port = port;
    this.info = {
      id: port.id,
      name: port.name ?? "Unknown MIDI Input",
      manufacturer: port.manufacturer ?? undefined,
    };
  }

  onMessage(handler: MidiMessageHandler): () => void {
    const listener = (event: WebMidiMessageEventLike) => {
      if (!event.data) return;
      handler(event.data, event.timeStamp ?? performance.now());
    };
    this.#port.addEventListener("midimessage", listener);
    return () => {
      this.#port.removeEventListener("midimessage", listener);
    };
  }

  async close(): Promise<void> {
    if (this.#port.close) {
      await this.#port.close();
    }
  }
}

/** Web MIDI Output を MidiOutputPort にラップする */
export class WebMidiOutputAdapter implements MidiOutputPort {
  readonly info: MidiPortInfo;
  readonly #port: WebMidiOutputLike;

  constructor(port: WebMidiOutputLike) {
    this.#port = port;
    this.info = {
      id: port.id,
      name: port.name ?? "Unknown MIDI Output",
      manufacturer: port.manufacturer ?? undefined,
    };
  }

  send(data: Uint8Array | readonly number[]): void {
    const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data);
    this.#port.send(bytes);
  }

  async close(): Promise<void> {
    if (this.#port.close) {
      await this.#port.close();
    }
  }
}

/** Web MIDI API を利用するトランスポート実装 */
export class WebMidiTransport implements MidiTransport {
  readonly input: MidiInputPort;
  readonly output: MidiOutputPort;
  readonly sysexEnabled: boolean;

  constructor(
    input: WebMidiInputLike,
    output: WebMidiOutputLike,
    sysexEnabled: boolean,
  ) {
    this.input = new WebMidiInputAdapter(input);
    this.output = new WebMidiOutputAdapter(output);
    this.sysexEnabled = sysexEnabled;
  }

  async close(): Promise<void> {
    await this.input.close?.();
    await this.output.close?.();
  }

  /**
   * ブラウザの navigator.requestMIDIAccess を使ってトランスポートを作成する。
   * SysEx 権限が拒否された場合は自動的に sysex: false で再試行し、
   * ドラムラック配列フォールバックで動作継続できるようにします。
   */
  static async request(
    options: WebMidiConnectOptions = {},
  ): Promise<WebMidiTransport> {
    const nav = globalThis.navigator as unknown as {
      requestMIDIAccess?: (opts?: {
        sysex?: boolean;
      }) => Promise<WebMidiAccessLike>;
    };
    if (!nav || typeof nav.requestMIDIAccess !== "function") {
      throw new Error(
        "この環境では Web MIDI API (navigator.requestMIDIAccess) が利用できません。",
      );
    }

    const wantSysEx = options.requestSysEx ?? true;
    let access: WebMidiAccessLike;
    if (wantSysEx) {
      try {
        access = await nav.requestMIDIAccess({ sysex: true });
      } catch {
        // SysEx がブラウザまたはユーザーにより拒否された場合は通常 MIDI のみで再取得
        access = await nav.requestMIDIAccess({ sysex: false });
      }
    } else {
      access = await nav.requestMIDIAccess({ sysex: false });
    }

    return WebMidiTransport.fromAccess(access, options);
  }

  /** 既存の MIDIAccess からポートを選択してトランスポートを構築する */
  static async fromAccess(
    access: WebMidiAccessLike,
    options: Pick<WebMidiConnectOptions, "inputFilter" | "outputFilter"> = {},
  ): Promise<WebMidiTransport> {
    const inputs = Array.from(access.inputs.values());
    const outputs = Array.from(access.outputs.values());

    const input = selectPort(inputs, options.inputFilter);
    const output = selectPort(outputs, options.outputFilter);

    if (!input) {
      throw new Error("条件に一致する MIDI 入力ポートが見つかりませんでした。");
    }
    if (!output) {
      throw new Error("条件に一致する MIDI 出力ポートが見つかりませんでした。");
    }

    await input.open?.();
    await output.open?.();

    return new WebMidiTransport(input, output, access.sysexEnabled);
  }
}

/** ポート名フィルタに従って最適なポートを 1 つ選ぶ */
function selectPort<
  T extends {
    readonly id: string;
    readonly name?: string | null;
    readonly manufacturer?: string | null;
  },
>(
  ports: readonly T[],
  filter?: string | RegExp | ((port: MidiPortInfo) => boolean),
): T | undefined {
  if (ports.length === 0) return undefined;
  if (!filter) {
    // Launchpad の MIDI ポート（DAW ポートではなく Programmer Mode 用ポート）を優先
    const preferred = ports.find((p) => {
      const name = (p.name ?? "").toLowerCase();
      return name.includes("launchpad") && !name.includes("daw");
    });
    return preferred ?? ports[0];
  }

  return ports.find((p) => {
    const info: MidiPortInfo = {
      id: p.id,
      name: p.name ?? "",
      manufacturer: p.manufacturer ?? undefined,
    };
    if (typeof filter === "string") {
      return info.name.toLowerCase().includes(filter.toLowerCase());
    }
    if (filter instanceof RegExp) {
      return filter.test(info.name);
    }
    return filter(info);
  });
}
