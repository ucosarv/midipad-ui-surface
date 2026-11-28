import assert from "node:assert/strict";
import {
  LinnStrument128Driver,
  LINNSTRUMENT_PALETTE,
  linnstrumentNoteToCoord,
  MockMidiTransport,
  type PadEvent,
  PadSurface,
} from "../mod.ts";

Deno.test("LinnStrument 128: 接続時全消灯・CC 20/21/22 LED出力・Channel Per Row 入力逆算", async () => {
  const transport = new MockMidiTransport({
    inputName: "LinnStrument MIDI",
    outputName: "LinnStrument MIDI",
    sysexEnabled: false,
  });

  // ポート名で自動判別され、接続直後に全 128 セルへ CC 20/21/22 (off=7) が送信される
  const surface = await PadSurface.connect(transport, { driver: "auto" });
  assert.equal(surface.driver.id, "linnstrument-128");
  assert.deepEqual(surface.gridSize, { width: 16, height: 8 });
  assert.equal(transport.sentMessages.length, 128 * 3);
  assert.deepEqual(Array.from(transport.sentMessages[2]!), [
    0xb0,
    22,
    LINNSTRUMENT_PALETTE.off,
  ]);

  transport.clearSent();

  // 左下 (0, 0) を赤、右上 (15, 7) をシアンに設定
  surface.setPad(0, 0, "red");
  surface.setPad(15, 7, "cyan");
  surface.flush();

  assert.deepEqual(
    transport.sentMessages.map((m) => Array.from(m)),
    [
      [0xb0, 20, 1],
      [0xb0, 21, 0],
      [0xb0, 22, LINNSTRUMENT_PALETTE.red],
      [0xb0, 20, 16],
      [0xb0, 21, 7],
      [0xb0, 22, LINNSTRUMENT_PALETTE.cyan],
    ],
  );

  // Channel Per Row 入力確認: Row 0 (Ch 1 = 0x90) Note 30 -> (0, 0), Row 7 (Ch 8 = 0x97) Note 80 -> (15, 7)
  const events: PadEvent[] = [];
  surface.onPadEvent((ev) => events.push(ev));

  transport.emitIncoming([0x90, 30, 100], 1);
  transport.emitIncoming([0x90, 30, 0], 2);
  transport.emitIncoming([0x97, 30 + 7 * 5 + 15, 90], 3);

  assert.deepEqual(events, [
    { x: 0, y: 0, pressed: true, velocity: 100, timestamp: 1 },
    { x: 0, y: 0, pressed: false, velocity: 0, timestamp: 2 },
    { x: 15, y: 7, pressed: true, velocity: 90, timestamp: 3 },
  ]);

  assert.equal(linnstrumentNoteToCoord(8, 30), null); // Row 8 は範囲外
  assert.equal(linnstrumentNoteToCoord(0, 29), null); // x = -1 は範囲外

  await surface.dispose();
});

Deno.test("LinnStrument 128: 動的キャリブレーション（bottomLeftNote / rowOffset / baseChannel）", async () => {
  const transport = new MockMidiTransport({
    inputName: "LinnStrument MIDI",
    outputName: "LinnStrument MIDI",
    sysexEnabled: false,
  });
  const surface = await PadSurface.connect(transport, {
    driver: "linnstrument-128",
    clearOnConnect: false,
  });
  assert.ok(surface.driver instanceof LinnStrument128Driver);

  // オクターブ下げ + 3度チューニング + Ch 2 開始へ動的変更
  surface.driver.setCalibration({
    bottomLeftNote: 24,
    rowOffset: 4,
    baseChannel: 1,
  });

  const events: PadEvent[] = [];
  surface.onPadEvent((ev) => events.push(ev));

  // (0, 0) = Ch 2 (0x91), Note 24 / (15, 3) = Ch 5 (0x94), Note 24 + 3*4 + 15 = 51
  transport.emitIncoming([0x91, 24, 100], 1);
  transport.emitIncoming([0x94, 51, 80], 2);

  assert.deepEqual(events, [
    { x: 0, y: 0, pressed: true, velocity: 100, timestamp: 1 },
    { x: 15, y: 3, pressed: true, velocity: 80, timestamp: 2 },
  ]);

  await surface.dispose();
});

Deno.test("LinnStrument 128: ChPerRow 逆順（Row 0 = Ch 8, Row 1 = Ch 7 ... Row 7 = Ch 1）", async () => {
  const transport = new MockMidiTransport({
    inputName: "LinnStrument MIDI",
    outputName: "LinnStrument MIDI",
    sysexEnabled: false,
  });
  const surface = await PadSurface.connect(transport, {
    driver: "linnstrument-128",
    clearOnConnect: false,
    linnstrumentOptions: {
      bottomLeftNote: 30,
      rowOffset: 5,
      baseChannel: 7, // Ch 8
      channelStep: -1, // 逆順
    },
  });

  const events: PadEvent[] = [];
  surface.onPadEvent((ev) => events.push(ev));

  // (0, 0) = Ch 8 (0x97), Note 30
  transport.emitIncoming([0x97, 30, 100], 1);
  // (0, 1) = Ch 7 (0x96), Note 35
  transport.emitIncoming([0x96, 35, 90], 2);
  // (15, 7) = Ch 1 (0x90), Note 30 + 7*5 + 15 = 80
  transport.emitIncoming([0x90, 80, 127], 3);
  // 範囲外チャンネル Ch 9 (0x98) は無視
  transport.emitIncoming([0x98, 25, 100], 4);

  assert.deepEqual(events, [
    { x: 0, y: 0, pressed: true, velocity: 100, timestamp: 1 },
    { x: 0, y: 1, pressed: true, velocity: 90, timestamp: 2 },
    { x: 15, y: 7, pressed: true, velocity: 127, timestamp: 3 },
  ]);

  await surface.dispose();
});
