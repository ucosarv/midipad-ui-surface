import assert from "node:assert/strict";
import {
  coordToPushNote,
  DEVICE_INQUIRY_REQUEST,
  identifyDriverFromInquiryReply,
  LAUNCHPAD_PALETTE,
  LINNSTRUMENT_PALETTE,
  MockMidiTransport,
  type PadEvent,
  PadSurface,
  PUSH_PALETTE,
  pushNoteToCoord,
} from "../mod.ts";

/** Launchpad Pro Mk3 の Device Inquiry 応答モック (family 23 01) */
const LP_PRO_MK3_INQUIRY_REPLY = [
  0xf0,
  0x7e,
  0x00,
  0x06,
  0x02,
  0x00,
  0x20,
  0x29,
  0x23,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x02,
  0x03,
  0xf7,
];

/** Ableton Push 3 の Device Inquiry 応答モック (Ableton ID 00 21 1D) */
const PUSH_3_INQUIRY_REPLY = [
  0xf0,
  0x7e,
  0x00,
  0x06,
  0x02,
  0x00,
  0x21,
  0x1d,
  0x01,
  0x01,
  0x00,
  0x00,
  0xf7,
];

Deno.test("Launchpad Pro Mk3: 自動判別・SysEx 02 0E・Programmer Mode 往復", async () => {
  assert.equal(
    identifyDriverFromInquiryReply(Uint8Array.from(LP_PRO_MK3_INQUIRY_REPLY)),
    "launchpad-pro-mk3",
  );

  const transport = new MockMidiTransport({
    sysexEnabled: true,
    onSend: (data, emitIncoming) => {
      if (
        data.length === DEVICE_INQUIRY_REQUEST.length &&
        data.every((b, i) => b === DEVICE_INQUIRY_REQUEST[i])
      ) {
        emitIncoming(LP_PRO_MK3_INQUIRY_REPLY);
      }
    },
  });

  const surface = await PadSurface.connect(transport, {
    driver: "auto",
    clearOnConnect: false,
  });
  assert.equal(surface.driver.id, "launchpad-pro-mk3");
  assert.deepEqual(
    Array.from(transport.sentMessages[1]!),
    [0xf0, 0x00, 0x20, 0x29, 0x02, 0x0e, 0x0e, 0x01, 0xf7],
  );

  transport.clearSent();
  surface.setPadImmediate(0, 0, "orange");
  assert.deepEqual(
    Array.from(transport.sentMessages[0]!),
    [
      0xf0,
      0x00,
      0x20,
      0x29,
      0x02,
      0x0e,
      0x03,
      0x00,
      11,
      LAUNCHPAD_PALETTE.orange,
      0xf7,
    ],
  );

  transport.clearSent();
  await surface.dispose();
  assert.deepEqual(
    Array.from(transport.sentMessages[1]!),
    [0xf0, 0x00, 0x20, 0x29, 0x02, 0x0e, 0x0e, 0x00, 0xf7],
  );
});

Deno.test("LinnStrument (200): 25×8 グリッド・CC 20/21/22・ChPerRow 入力", async () => {
  const transport = new MockMidiTransport({
    inputName: "LinnStrument 200 MIDI",
    outputName: "LinnStrument 200 MIDI",
    sysexEnabled: false,
  });

  const surface = await PadSurface.connect(transport, {
    driver: "auto",
    clearOnConnect: false,
  });
  assert.equal(surface.driver.id, "linnstrument-200");
  assert.deepEqual(surface.gridSize, { width: 25, height: 8 });

  // 右上隅 (24, 7) をピンク点灯 → CC 20 = 25, CC 21 = 7, CC 22 = 11
  surface.setPadImmediate(24, 7, "pink");
  assert.deepEqual(
    transport.sentMessages.map((m) => Array.from(m)),
    [
      [0xb0, 20, 25],
      [0xb0, 21, 7],
      [0xb0, 22, LINNSTRUMENT_PALETTE.pink],
    ],
  );

  const events: PadEvent[] = [];
  surface.onPadEvent((ev) => events.push(ev));
  // (24, 7) = Ch 8 (0x97), Note 30 + 7*5 + 24 = 89
  transport.emitIncoming([0x97, 89, 110], 10);
  assert.deepEqual(events, [
    { x: 24, y: 7, pressed: true, velocity: 110, timestamp: 10 },
  ]);

  await surface.dispose();
});

Deno.test("Ableton Push 3: 座標往復変換・自動判別・User Mode SysEx・LED出力", async () => {
  assert.equal(coordToPushNote(0, 0), 36);
  assert.equal(coordToPushNote(7, 0), 43);
  assert.equal(coordToPushNote(0, 7), 92);
  assert.equal(coordToPushNote(7, 7), 99);
  assert.equal(pushNoteToCoord(35), null);
  assert.equal(pushNoteToCoord(100), null);

  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      assert.deepEqual(pushNoteToCoord(coordToPushNote(x, y)), { x, y });
    }
  }

  assert.equal(
    identifyDriverFromInquiryReply(Uint8Array.from(PUSH_3_INQUIRY_REPLY)),
    "ableton-push-3",
  );

  const transport = new MockMidiTransport({
    inputName: "Ableton Push 3 User Port",
    outputName: "Ableton Push 3 User Port",
    sysexEnabled: true,
  });

  const surface = await PadSurface.connect(transport, {
    driver: "auto",
    clearOnConnect: false,
  });
  assert.equal(surface.driver.id, "ableton-push-3");
  // User Mode 切替 SysEx
  assert.deepEqual(
    Array.from(transport.sentMessages[0]!),
    [0xf0, 0x00, 0x21, 0x1d, 0x01, 0x01, 0x0a, 0x01, 0xf7],
  );

  transport.clearSent();
  surface.setPadImmediate(7, 7, "red");
  assert.deepEqual(
    Array.from(transport.sentMessages[0]!),
    [0x90, 99, PUSH_PALETTE.red],
  );

  const events: PadEvent[] = [];
  surface.onPadEvent((ev) => events.push(ev));
  transport.emitIncoming([0x90, 36, 95], 1);
  transport.emitIncoming([0x80, 36, 0], 2);
  assert.deepEqual(events, [
    { x: 0, y: 0, pressed: true, velocity: 95, timestamp: 1 },
    { x: 0, y: 0, pressed: false, velocity: 0, timestamp: 2 },
  ]);

  transport.clearSent();
  await surface.dispose();
  // 全64パッド消灯 (64件) + Live Mode 復帰 SysEx (1件)
  assert.equal(transport.sentMessages.length, 65);
  assert.deepEqual(
    Array.from(transport.sentMessages[64]!),
    [0xf0, 0x00, 0x21, 0x1d, 0x01, 0x01, 0x0a, 0x00, 0xf7],
  );
});
