import assert from "node:assert/strict";
import {
  coordToDrumRackNote,
  type IntervalTimer,
  LAUNCHPAD_PALETTE,
  MockMidiTransport,
  PadSurface,
} from "../mod.ts";

/** 決定論的テスト用の手動制御タイマー */
class ManualTimer implements IntervalTimer {
  #nextId = 1;
  readonly #callbacks = new Map<number, () => void>();

  get activeTimers(): number {
    return this.#callbacks.size;
  }

  setInterval(callback: () => void, _ms: number): number {
    const id = this.#nextId++;
    this.#callbacks.set(id, callback);
    return id;
  }

  clearInterval(id: unknown): void {
    this.#callbacks.delete(id as number);
  }

  tick(): void {
    for (const cb of this.#callbacks.values()) {
      cb();
    }
  }
}

Deno.test("ソフトウェア点滅エミュレーション: Flash(速い) と Pulse(2倍遅い) で周期を区別する", async () => {
  const timer = new ManualTimer();
  const transport = new MockMidiTransport({ sysexEnabled: false });
  const surface = await PadSurface.connect(transport, {
    driver: "drum-rack",
    clearOnConnect: false,
    timer,
    blinkIntervalMs: 250,
  });

  // 初期状態ではタイマーは起動していない
  assert.equal(timer.activeTimers, 0);

  // flash と pulse を登録
  surface.setPad(0, 0, { color: "red", mode: "flash", flashColor: "blue" });
  surface.setPad(1, 0, { color: "green", mode: "pulse" });
  surface.flush();

  assert.equal(timer.activeTimers, 1);
  // step 0: flash=red, pulse=green
  assert.deepEqual(
    transport.sentMessages.map((m) => Array.from(m)),
    [
      [0x90, coordToDrumRackNote(0, 0), LAUNCHPAD_PALETTE.red],
      [0x90, coordToDrumRackNote(1, 0), LAUNCHPAD_PALETTE.green],
    ],
  );

  // step 1: flash は blue へ切替、pulse はまだ green のまま（差分送信されない）
  transport.clearSent();
  timer.tick();
  assert.deepEqual(
    transport.sentMessages.map((m) => Array.from(m)),
    [
      [0x90, coordToDrumRackNote(0, 0), LAUNCHPAD_PALETTE.blue],
    ],
  );

  // step 2: flash は red へ戻り、pulse がここで off へ切替
  transport.clearSent();
  timer.tick();
  assert.deepEqual(
    transport.sentMessages.map((m) => Array.from(m)),
    [
      [0x90, coordToDrumRackNote(0, 0), LAUNCHPAD_PALETTE.red],
      [0x90, coordToDrumRackNote(1, 0), LAUNCHPAD_PALETTE.off],
    ],
  );

  // step 3: flash は blue、pulse は off のまま
  transport.clearSent();
  timer.tick();
  assert.deepEqual(
    transport.sentMessages.map((m) => Array.from(m)),
    [
      [0x90, coordToDrumRackNote(0, 0), LAUNCHPAD_PALETTE.blue],
    ],
  );

  // 両方を通常色（static）へ戻すとタイマーが自動停止する
  surface.setPad(0, 0, "white");
  surface.setPad(1, 0, "off");
  surface.flush();
  assert.equal(timer.activeTimers, 0);

  await surface.dispose();
});

Deno.test("ソフトウェア点滅エミュレーション: dispose() 時にタイマーが確実に停止する", async () => {
  const timer = new ManualTimer();
  const transport = new MockMidiTransport({ sysexEnabled: false });
  const surface = await PadSurface.connect(transport, {
    driver: "drum-rack",
    timer,
  });

  surface.setPadImmediate(0, 0, { color: "yellow", mode: "flash" });
  assert.equal(timer.activeTimers, 1);

  await surface.dispose();
  assert.equal(timer.activeTimers, 0);
});
