/**
 * Roger Linn Design LinnStrument 128 ドライバ（16列 × 8行、左下原点）
 */

import type { GridSize } from "../types.ts";
import {
  type LinnStrumentCalibration,
  LinnStrumentDriverBase,
  type LinnStrumentDriverOptions,
  linnstrumentNoteToCoord,
} from "./linnstrument_base.ts";

export {
  type LinnStrumentCalibration,
  LinnStrumentDriverBase,
  type LinnStrumentDriverOptions,
  linnstrumentNoteToCoord,
};

/** LinnStrument 128（16×8）ドライバ */
export class LinnStrument128Driver extends LinnStrumentDriverBase {
  readonly id = "linnstrument-128";
  readonly name = "Roger Linn LinnStrument 128";
  readonly gridSize: GridSize = Object.freeze({ width: 16, height: 8 });
}
