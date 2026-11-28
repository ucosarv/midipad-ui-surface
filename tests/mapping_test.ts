import assert from "node:assert/strict";
import {
  coordToDrumRackNote,
  coordToProgrammerNote,
  drumRackNoteToCoord,
  programmerNoteToCoord,
} from "../mod.ts";

Deno.test("Launchpad Programmer Mode: 四隅と全64パッドの往復変換", () => {
  assert.equal(coordToProgrammerNote(0, 0), 11);
  assert.equal(coordToProgrammerNote(7, 0), 18);
  assert.equal(coordToProgrammerNote(0, 7), 81);
  assert.equal(coordToProgrammerNote(7, 7), 88);

  const seenNotes = new Set<number>();
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const note = coordToProgrammerNote(x, y);
      seenNotes.add(note);
      assert.deepEqual(programmerNoteToCoord(note), { x, y });
    }
  }
  assert.equal(seenNotes.size, 64);

  // 周辺ボタンや範囲外ノートは null
  assert.equal(programmerNoteToCoord(19), null);
  assert.equal(programmerNoteToCoord(89), null);
  assert.equal(programmerNoteToCoord(91), null);
  assert.equal(programmerNoteToCoord(10), null);
  assert.throws(() => coordToProgrammerNote(-1, 0), RangeError);
  assert.throws(() => coordToProgrammerNote(8, 0), RangeError);
});

Deno.test("ドラムラック配列 (Ableton 64パッド標準): 4象限の境界と全64パッド往復変換", () => {
  // 左下象限 (36..51)
  assert.equal(coordToDrumRackNote(0, 0), 36);
  assert.equal(coordToDrumRackNote(3, 0), 39);
  assert.equal(coordToDrumRackNote(0, 1), 40);
  assert.equal(coordToDrumRackNote(3, 3), 51);

  // 左上象限 (52..67)
  assert.equal(coordToDrumRackNote(0, 4), 52);
  assert.equal(coordToDrumRackNote(3, 7), 67);

  // 右下象限 (68..83)
  assert.equal(coordToDrumRackNote(4, 0), 68);
  assert.equal(coordToDrumRackNote(7, 3), 83);

  // 右上象限 (84..99)
  assert.equal(coordToDrumRackNote(4, 4), 84);
  assert.equal(coordToDrumRackNote(7, 7), 99);

  const seenNotes = new Set<number>();
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const note = coordToDrumRackNote(x, y);
      assert.ok(note >= 36 && note <= 99);
      seenNotes.add(note);
      assert.deepEqual(drumRackNoteToCoord(note), { x, y });
    }
  }
  assert.equal(seenNotes.size, 64);

  // 範囲外ノートは null
  assert.equal(drumRackNoteToCoord(35), null);
  assert.equal(drumRackNoteToCoord(100), null);
  assert.throws(() => coordToDrumRackNote(0, 8), RangeError);
});
