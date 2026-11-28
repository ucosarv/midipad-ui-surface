/**
 * Roger Linn Design LinnStrument (200) ドライバ（25列 × 8行、左下原点）
 */

import type { GridSize } from "../types.ts";
import { LinnStrumentDriverBase } from "./linnstrument_base.ts";

/** LinnStrument (200)（25×8）ドライバ */
export class LinnStrument200Driver extends LinnStrumentDriverBase {
  readonly id = "linnstrument-200";
  readonly name = "Roger Linn LinnStrument (200)";
  readonly gridSize: GridSize = Object.freeze({ width: 25, height: 8 });
}
