import assert from "node:assert/strict";
import {
  DEVICE_INQUIRY_REQUEST,
  identifyDriverFromInquiryReply,
  MockMidiTransport,
  PadSurface,
} from "../mod.ts";

/** Launchpad X の Universal Device Inquiry 応答モック */
const LPX_INQUIRY_REPLY = [
  0xf0,
  0x7e,
  0x00,
  0x06,
  0x02,
  0x00,
  0x20,
  0x29,
  0x03,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x02,
  0x03,
  0xf7,
];

/** Launchpad Mini Mk3 の Universal Device Inquiry 応答モック */
const LP_MINI_MK3_INQUIRY_REPLY = [
  0xf0,
  0x7e,
  0x00,
  0x06,
  0x02,
  0x00,
  0x20,
  0x29,
  0x13,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x02,
  0x03,
  0xf7,
];

Deno.test("Device Inquiry 応答のパース", () => {
  assert.equal(
    identifyDriverFromInquiryReply(Uint8Array.from(LPX_INQUIRY_REPLY)),
    "launchpad-x",
  );
  assert.equal(
    identifyDriverFromInquiryReply(Uint8Array.from(LP_MINI_MK3_INQUIRY_REPLY)),
    "launchpad-mini-mk3",
  );
  assert.equal(
    identifyDriverFromInquiryReply(
      Uint8Array.from([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x43, 0x00, 0x00, 0xf7]),
    ),
    null,
  );
});

Deno.test("自動判別: Launchpad X 応答で launchpad-x ドライバが選択される", async () => {
  const transport = new MockMidiTransport({
    sysexEnabled: true,
    onSend: (data, emitIncoming) => {
      if (
        data.length === DEVICE_INQUIRY_REQUEST.length &&
        data.every((b, i) => b === DEVICE_INQUIRY_REQUEST[i])
      ) {
        emitIncoming(LPX_INQUIRY_REPLY);
      }
    },
  });

  const surface = await PadSurface.connect(transport, {
    driver: "auto",
    inquiryTimeoutMs: 50,
  });
  assert.equal(surface.driver.id, "launchpad-x");
  await surface.dispose();
});

Deno.test("自動判別: 応答タイムアウト時はドラムラック配列へフォールバックする", async () => {
  const transport = new MockMidiTransport({ sysexEnabled: true });
  const surface = await PadSurface.connect(transport, {
    driver: "auto",
    inquiryTimeoutMs: 20,
  });
  assert.equal(surface.driver.id, "drum-rack");
  await surface.dispose();
});

Deno.test("自動判別: SysEx 無効環境では Inquiry を送らず即座にドラムラック配列へフォールバック", async () => {
  const transport = new MockMidiTransport({ sysexEnabled: false });
  const surface = await PadSurface.connect(transport, {
    driver: "auto",
    clearOnConnect: false,
  });
  assert.equal(surface.driver.id, "drum-rack");
  assert.equal(transport.sentMessages.length, 0);
  await surface.dispose();
});
