/**
 * 64パッド（可変グリッド対応）抽象化レイヤーのメインクラス: PadSurface
 * - 左下原点 (0, 0) の統一座標 API
 * - 内部フレームバッファによる差分更新 & 一括 flush()
 * - 非対応デバイス向けソフトウェア点滅エミュレーション
 * - パッド押下/離鍵イベントの購読
 * - 終了時の自動クリーンアップ（全消灯・Programmer Mode 復帰）
 */

import {
  type IntervalTimer,
  SoftwareBlinkScheduler,
} from "./blink_scheduler.ts";
import {
  createBuiltinDriver,
  detectDriver,
  type DetectDriverOptions,
} from "./detector.ts";
import type { PadDeviceDriver } from "./drivers/driver.ts";
import type { MidiTransport } from "./transport/midi_transport.ts";
import {
  type BuiltinDriverId,
  type GridSize,
  ledStatesEqual,
  normalizeLedState,
  OFF_LED_STATE,
  type PadEventListener,
  type PadLedChange,
  type PadLedInput,
  type PadLedState,
} from "./types.ts";

/** PadSurface.connect に渡す接続オプション */
export interface PadSurfaceOptions extends DetectDriverOptions {
  /**
   * 使用するドライバの指定
   * - "auto"（デフォルト）: Device Inquiry で自動判別し、不明時はドラムラック配列へフォールバック
   * - 組み込みドライバ ID: "launchpad-x" | "launchpad-mini-mk3" | "drum-rack"
   * - カスタムドライバインスタンス: PadDeviceDriver
   */
  readonly driver?: "auto" | BuiltinDriverId | PadDeviceDriver;
  /** connect() 直後に全パッドを強制消灯してハードウェア状態を初期化するか（デフォルト: true） */
  readonly clearOnConnect?: boolean;
  /** dispose() 時に全 LED を消灯するか（デフォルト: true） */
  readonly clearOnDispose?: boolean;
  /** dispose() 時に Programmer Mode 等から通常モードへ復帰するか（デフォルト: true） */
  readonly restoreModeOnDispose?: boolean;
  /** dispose() 時にトランスポート自体も close() するか（デフォルト: false） */
  readonly closeTransportOnDispose?: boolean;
  /** ソフトウェア点滅エミュレーションの切替間隔（ミリ秒、デフォルト: 250） */
  readonly blinkIntervalMs?: number;
  /** テスト用のカスタムタイマー注入（通常は省略） */
  readonly timer?: IntervalTimer;
}

/** 64パッド（可変グリッド対応）の統一コントローラークラス */
export class PadSurface {
  readonly driver: PadDeviceDriver;
  readonly gridSize: GridSize;

  readonly #transport: MidiTransport;
  readonly #clearOnDispose: boolean;
  readonly #restoreModeOnDispose: boolean;
  readonly #closeTransportOnDispose: boolean;
  readonly #listeners = new Set<PadEventListener>();
  readonly #blinkScheduler: SoftwareBlinkScheduler;

  /** アプリ側が設定した最新の論理 LED 状態 */
  readonly #desired: PadLedState[];
  /** デバイスへ最後に送信済みの実効 LED 状態 */
  readonly #sent: PadLedState[];

  #unsubscribeMidi: (() => void) | null = null;
  #disposed = false;

  private constructor(
    transport: MidiTransport,
    driver: PadDeviceDriver,
    options: PadSurfaceOptions,
  ) {
    this.#transport = transport;
    this.driver = driver;
    this.gridSize = driver.gridSize;
    this.#clearOnDispose = options.clearOnDispose ?? true;
    this.#restoreModeOnDispose = options.restoreModeOnDispose ?? true;
    this.#closeTransportOnDispose = options.closeTransportOnDispose ?? false;

    const total = this.gridSize.width * this.gridSize.height;
    this.#desired = new Array<PadLedState>(total).fill(OFF_LED_STATE);
    this.#sent = new Array<PadLedState>(total).fill(OFF_LED_STATE);

    this.#blinkScheduler = new SoftwareBlinkScheduler(
      options.blinkIntervalMs ?? 250,
      (changes) => this.#applyEffectiveChanges(changes),
      options.timer,
    );

    // 入力 MIDI メッセージの購読を開始
    this.#unsubscribeMidi = this.#transport.input.onMessage(
      (data, timestamp) => {
        if (this.#disposed) return;
        const event = this.driver.parseIncoming(data, timestamp);
        if (!event) return;
        for (const listener of this.#listeners) {
          listener(event);
        }
      },
    );
  }

  /**
   * トランスポートへ接続し、ドライバの判別と初期化を行って PadSurface を生成する
   */
  static async connect(
    transport: MidiTransport,
    options: PadSurfaceOptions = {},
  ): Promise<PadSurface> {
    const driverSpec = options.driver ?? "auto";
    let driver: PadDeviceDriver;

    if (driverSpec === "auto") {
      driver = await detectDriver(transport, options);
    } else if (typeof driverSpec === "string") {
      driver = createBuiltinDriver(
        driverSpec,
        options.drumRackOptions,
        options.linnstrumentOptions,
        options.push3Options,
      );
    } else {
      driver = driverSpec;
    }

    await driver.initialize(transport.output);
    const surface = new PadSurface(transport, driver, options);
    if (options.clearOnConnect ?? true) {
      surface.forceClearAll();
    }
    return surface;
  }

  /** すでに dispose() 済みかどうか */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** パッド押下・離鍵イベントを購読する（返り値の関数で解除） */
  onPadEvent(listener: PadEventListener): () => void {
    this.#assertNotDisposed();
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** 指定座標の現在の論理 LED 状態を取得する */
  getPad(x: number, y: number): PadLedState {
    const idx = this.#coordToIndex(x, y);
    return this.#desired[idx]!;
  }

  /**
   * 指定座標の LED 状態を内部バッファに書き込む（flush() まで送信されない）
   */
  setPad(x: number, y: number, input: PadLedInput): void {
    this.#assertNotDisposed();
    const idx = this.#coordToIndex(x, y);
    this.#desired[idx] = normalizeLedState(input);
  }

  /**
   * 指定座標の LED 状態を書き込み、即座に差分を送信するショートカット
   */
  setPadImmediate(x: number, y: number, input: PadLedInput): void {
    this.setPad(x, y, input);
    this.flush();
  }

  /** 全パッドを指定の色・状態で塗りつぶす（flush() まで送信されない） */
  fill(input: PadLedInput): void {
    this.#assertNotDisposed();
    const state = normalizeLedState(input);
    this.#desired.fill(state);
  }

  /** 全パッドを消灯状態にする（flush() まで送信されない） */
  clear(): void {
    this.fill("off");
  }

  /**
   * 差分を無視して全パッドへ消灯コマンドを強制送信する
   * （LinnStrument 等の本体デフォルト点灯を接続直後に確実に消す用途）
   */
  forceClearAll(): void {
    this.#assertNotDisposed();
    this.#blinkScheduler.dispose();
    const { width, height } = this.gridSize;
    const clearChanges: PadLedChange[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        this.#desired[idx] = OFF_LED_STATE;
        this.#sent[idx] = OFF_LED_STATE;
        clearChanges.push({ x, y, state: OFF_LED_STATE });
      }
    }
    this.driver.render(this.#transport.output, clearChanges);
  }

  /**
   * 内部バッファと前回送信済み状態の差分だけを抽出し、デバイスへ一括送信する
   * @returns 実際に送信されたパッド変更件数
   */
  flush(): number {
    this.#assertNotDisposed();
    const { width, height } = this.gridSize;
    const changes: PadLedChange[] = [];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const desired = this.#desired[idx]!;
        const effective = this.#syncBlinkAndResolve(x, y, desired);

        if (!ledStatesEqual(effective, this.#sent[idx]!)) {
          changes.push({ x, y, state: effective });
        }
      }
    }

    return this.#applyEffectiveChanges(changes);
  }

  /**
   * 終了クリーンアップを実行する（複数回呼んでも安全）
   * 1. ソフトウェア点滅タイマー停止
   * 2. 全 LED 消灯（clearOnDispose が true の場合）
   * 3. Programmer Mode 等からの復帰（restoreModeOnDispose が true の場合）
   * 4. MIDI 入力リスナー解除・必要に応じトランスポートクローズ
   */
  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#blinkScheduler.dispose();

    try {
      if (this.#clearOnDispose) {
        const { width, height } = this.gridSize;
        const clearChanges: PadLedChange[] = [];
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            this.#desired[idx] = OFF_LED_STATE;
            clearChanges.push({ x, y, state: OFF_LED_STATE });
            this.#sent[idx] = OFF_LED_STATE;
          }
        }
        this.driver.render(this.#transport.output, clearChanges);
      }

      await this.driver.dispose(this.#transport.output, {
        restoreMode: this.#restoreModeOnDispose,
      });
    } finally {
      this.#unsubscribeMidi?.();
      this.#unsubscribeMidi = null;
      this.#listeners.clear();

      if (this.#closeTransportOnDispose) {
        await this.#transport.close?.();
      }
    }
  }

  /** ソフトウェア点滅の登録・解除を同期し、デバイスへ送る実効状態を返す */
  #syncBlinkAndResolve(x: number, y: number, state: PadLedState): PadLedState {
    const needsSoftwareBlink =
      (state.mode === "flash" && !this.driver.capabilities.hardwareFlash) ||
      (state.mode === "pulse" && !this.driver.capabilities.hardwarePulse);

    if (needsSoftwareBlink) {
      this.#blinkScheduler.register(x, y, state);
      return this.#blinkScheduler.resolveState(state);
    }

    this.#blinkScheduler.unregister(x, y);
    return state;
  }

  /** 実効 LED 変更リストをドライバ経由で送信し、送信済みバッファを更新する */
  #applyEffectiveChanges(changes: readonly PadLedChange[]): number {
    if (changes.length === 0 || this.#disposed) return 0;

    const actualChanges: PadLedChange[] = [];
    const { width } = this.gridSize;
    for (const change of changes) {
      const idx = change.y * width + change.x;
      if (!ledStatesEqual(change.state, this.#sent[idx]!)) {
        this.#sent[idx] = change.state;
        actualChanges.push(change);
      }
    }

    if (actualChanges.length > 0) {
      this.driver.render(this.#transport.output, actualChanges);
    }
    return actualChanges.length;
  }

  #coordToIndex(x: number, y: number): number {
    const { width, height } = this.gridSize;
    if (
      !Number.isInteger(x) || !Number.isInteger(y) ||
      x < 0 || x >= width || y < 0 || y >= height
    ) {
      throw new RangeError(
        `座標 (${x}, ${y}) はグリッド範囲外です（幅: 0..${
          width - 1
        }, 高さ: 0..${height - 1}）`,
      );
    }
    return y * width + x;
  }

  #assertNotDisposed(): void {
    if (this.#disposed) {
      throw new Error("この PadSurface はすでに dispose() されています。");
    }
  }
}
