/**
 * ハードウェア点滅に非対応なデバイス（ドラムラック配列、LinnStrument 等）向けの
 * ソフトウェア点滅エミュレータ
 * - flash: 1 tick ごとに交互点灯（速い点滅：デフォルト 250ms ON / 250ms OFF）
 * - pulse: 2 tick ごとに交互点灯（遅い点滅：デフォルト 500ms ON / 500ms OFF）
 */

import type { PadLedChange, PadLedState } from "./types.ts";

/** タイマー実装の抽象（ユニットテスト時に手動クロックを注入可能にする） */
export interface IntervalTimer {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

/** 登録された点滅セルの情報 */
interface BlinkEntry {
  readonly x: number;
  readonly y: number;
  readonly state: PadLedState;
}

/** デフォルトのブラウザ / Deno 共通タイマー */
const DEFAULT_TIMER: IntervalTimer = {
  setInterval: (cb, ms) => globalThis.setInterval(cb, ms),
  clearInterval: (id) =>
    globalThis.clearInterval(id as ReturnType<typeof globalThis.setInterval>),
};

/**
 * ソフトウェア点滅スケジューラ
 * 点滅対象のパッドが 1 つ以上ある間だけタイマーを起動し、
 * 0 件になるか dispose() されると自動的にタイマーを停止します。
 */
export class SoftwareBlinkScheduler {
  readonly #intervalMs: number;
  readonly #timer: IntervalTimer;
  readonly #onTick: (changes: readonly PadLedChange[]) => void;
  readonly #entries = new Map<string, BlinkEntry>();

  #timerId: unknown = null;
  /** 0, 1, 2, 3... と進むステップカウンタ（flash は 2 周期、pulse は 4 周期） */
  #step = 0;

  constructor(
    intervalMs: number,
    onTick: (changes: readonly PadLedChange[]) => void,
    timer: IntervalTimer = DEFAULT_TIMER,
  ) {
    if (intervalMs <= 0) {
      throw new RangeError(
        `blinkIntervalMs は正の数で指定してください: ${intervalMs}`,
      );
    }
    this.#intervalMs = intervalMs;
    this.#onTick = onTick;
    this.#timer = timer;
  }

  /** 現在のステップ値 */
  get step(): number {
    return this.#step;
  }

  /** 現在の flash フェーズ（true: メイン色, false: 交互色） */
  get phase(): boolean {
    return (this.#step % 2) === 0;
  }

  /** 現在ソフトウェア点滅に登録されているパッド数 */
  get activeCount(): number {
    return this.#entries.size;
  }

  /** 指定座標のソフトウェア点滅を登録または更新する */
  register(x: number, y: number, state: PadLedState): void {
    const key = `${x},${y}`;
    this.#entries.set(key, { x, y, state });
    this.#ensureStarted();
  }

  /** 指定座標のソフトウェア点滅を解除する */
  unregister(x: number, y: number): void {
    const key = `${x},${y}`;
    this.#entries.delete(key);
    if (this.#entries.size === 0) {
      this.#stop();
    }
  }

  /** 現在のステップにおける静的点灯状態（static）へ解決する */
  resolveState(state: PadLedState): PadLedState {
    if (state.mode === "pulse") {
      // pulse は flash の 2 倍の遅い周期（step 0,1 = ON / step 2,3 = OFF）で区別する
      const pulseOn = (this.#step % 4) < 2;
      return {
        color: pulseOn ? state.color : "off",
        mode: "static",
        flashColor: "off",
      };
    }

    // flash は 1 step ごとの速い点滅（step 0 = color / step 1 = flashColor）
    const flashOn = (this.#step % 2) === 0;
    return {
      color: flashOn ? state.color : state.flashColor,
      mode: "static",
      flashColor: "off",
    };
  }

  /** すべての登録を解除し、タイマーを停止する */
  dispose(): void {
    this.#entries.clear();
    this.#stop();
    this.#step = 0;
  }

  #ensureStarted(): void {
    if (this.#timerId !== null) return;
    this.#timerId = this.#timer.setInterval(() => {
      this.#step = (this.#step + 1) % 4;
      if (this.#entries.size === 0) return;
      const changes: PadLedChange[] = [];
      for (const entry of this.#entries.values()) {
        changes.push({
          x: entry.x,
          y: entry.y,
          state: this.resolveState(entry.state),
        });
      }
      this.#onTick(changes);
    }, this.#intervalMs);
  }

  #stop(): void {
    if (this.#timerId !== null) {
      this.#timer.clearInterval(this.#timerId);
      this.#timerId = null;
    }
  }
}
