import assert from "node:assert/strict";
import {
  LAUNCHPAD_PALETTE,
  MockMidiTransport,
  type PadEvent,
  PadSurface,
} from "../mod.ts";

Deno.test("Launchpad X: Programmer Mode 初期化・SysEx 一括LED更新・終了時復帰", async () => {
  const transport = new MockMidiTransport();
  const surface = await PadSurface.connect(transport, {
    driver: "launchpad-x",
  });

  // 初期化時に Programmer Mode 開始 SysEx (02 0C 0E 01) + 全消灯 SysEx (03) が送信される
  assert.equal(transport.sentMessages.length, 2);
  assert.deepEqual(
    Array.from(transport.sentMessages[0]!),
    [0xf0, 0x00, 0x20, 0x29, 0x02, 0x0c, 0x0e, 0x01, 0xf7],
  );
  assert.equal(transport.sentMessages[1]![6], 0x03);

  transport.clearSent();

  // Static / Flash / Pulse を混在させて一括 flush
  surface.setPad(0, 0, "red");
  surface.setPad(1, 0, { color: "cyan", mode: "flash", flashColor: "white" });
  surface.setPad(7, 7, { color: "green", mode: "pulse" });
  const count = surface.flush();

  assert.equal(count, 3);
  assert.equal(transport.sentMessages.length, 1);
  assert.deepEqual(Array.from(transport.sentMessages[0]!), [
    0xf0,
    0x00,
    0x20,
    0x29,
    0x02,
    0x0c,
    0x03, // LED Lighting
    0x00,
    11,
    LAUNCHPAD_PALETTE.red, // (0,0) Static Red
    0x01,
    12,
    LAUNCHPAD_PALETTE.white,
    LAUNCHPAD_PALETTE.cyan, // (1,0) Flash B=white, A=cyan
    0x02,
    88,
    LAUNCHPAD_PALETTE.green, // (7,7) Pulse Green
    0xf7,
  ]);

  transport.clearSent();
  await surface.dispose();

  // 終了時に全消灯 SysEx + Live Mode 復帰 SysEx (02 0C 0E 00) が送信される
  assert.equal(transport.sentMessages.length, 2);
  assert.equal(transport.sentMessages[0]![6], 0x03); // 全64パッド消灯
  assert.deepEqual(
    Array.from(transport.sentMessages[1]!),
    [0xf0, 0x00, 0x20, 0x29, 0x02, 0x0c, 0x0e, 0x00, 0xf7],
  );
});

Deno.test("Launchpad Mini Mk3: モデル ID 0x0D とパッド入力イベント正規化", async () => {
  const transport = new MockMidiTransport();
  const surface = await PadSurface.connect(transport, {
    driver: "launchpad-mini-mk3",
  });

  // Mini Mk3 の Programmer Mode 開始 SysEx (02 0D 0E 01)
  assert.deepEqual(
    Array.from(transport.sentMessages[0]!),
    [0xf0, 0x00, 0x20, 0x29, 0x02, 0x0d, 0x0e, 0x01, 0xf7],
  );

  const events: PadEvent[] = [];
  surface.onPadEvent((ev) => events.push(ev));

  // (0, 0) 押下 (Note 11, vel 100)
  transport.emitIncoming([0x90, 11, 100], 10);
  // (0, 0) 離鍵 (Note On vel 0)
  transport.emitIncoming([0x90, 11, 0], 20);
  // (7, 7) 押下 → Note Off 離鍵
  transport.emitIncoming([0x90, 88, 127], 30);
  transport.emitIncoming([0x80, 88, 64], 40);
  // 周辺ボタン (Note 19) は無視される
  transport.emitIncoming([0x90, 19, 127], 50);

  assert.deepEqual(events, [
    { x: 0, y: 0, pressed: true, velocity: 100, timestamp: 10 },
    { x: 0, y: 0, pressed: false, velocity: 0, timestamp: 20 },
    { x: 7, y: 7, pressed: true, velocity: 127, timestamp: 30 },
    { x: 7, y: 7, pressed: false, velocity: 0, timestamp: 40 },
  ]);

  await surface.dispose();
});
