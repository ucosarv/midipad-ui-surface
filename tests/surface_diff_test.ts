import assert from "node:assert/strict";
import { MockMidiTransport, PadSurface } from "../mod.ts";

Deno.test("PadSurface: 差分更新・setPadImmediate・dispose 冪等性", async () => {
  const transport = new MockMidiTransport();
  const surface = await PadSurface.connect(transport, {
    driver: "launchpad-x",
  });
  transport.clearSent();

  // バッファに書き込むだけでは送信されない
  surface.setPad(2, 3, "blue");
  surface.setPad(4, 5, "yellow");
  assert.equal(transport.sentMessages.length, 0);

  // flush() で 2 件だけ送信
  assert.equal(surface.flush(), 2);
  assert.equal(transport.sentMessages.length, 1);

  // 変更がなければ再 flush() は 0 件で送信しない
  transport.clearSent();
  surface.setPad(2, 3, "blue");
  assert.equal(surface.flush(), 0);
  assert.equal(transport.sentMessages.length, 0);

  // setPadImmediate は即時 1 件だけ送信
  surface.setPadImmediate(0, 0, "magenta");
  assert.equal(transport.sentMessages.length, 1);

  // dispose() は複数回呼んでも 1 回だけ実行される
  transport.clearSent();
  await surface.dispose();
  const sentOnFirstDispose = transport.sentMessages.length;
  assert.equal(sentOnFirstDispose, 2);

  await surface.dispose();
  assert.equal(transport.sentMessages.length, sentOnFirstDispose);
  assert.equal(surface.disposed, true);
  assert.throws(() => surface.setPad(0, 0, "red"));
});

Deno.test("PadSurface: dispose オプション（restoreModeOnDispose / clearOnDispose）", async () => {
  const transport = new MockMidiTransport();
  const surface = await PadSurface.connect(transport, {
    driver: "launchpad-x",
    clearOnDispose: false,
    restoreModeOnDispose: false,
    closeTransportOnDispose: true,
  });
  transport.clearSent();

  await surface.dispose();
  assert.equal(transport.sentMessages.length, 0);
  assert.equal(transport.closed, true);
});
