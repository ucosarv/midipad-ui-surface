/**
 * Novation Launchpad X ドライバ（SysEx Model ID: 0x0C / Programmer Mode）
 */

import { NovationMk3DriverBase } from "./novation_mk3_base.ts";

export class LaunchpadXDriver extends NovationMk3DriverBase {
  readonly id = "launchpad-x";
  readonly name = "Novation Launchpad X";
  protected readonly modelId = 0x0c;
}
