/**
 * Novation Launchpad Pro Mk3 ドライバ（SysEx Model ID: 0x0E / Programmer Mode）
 */

import { NovationMk3DriverBase } from "./novation_mk3_base.ts";

export class LaunchpadProMk3Driver extends NovationMk3DriverBase {
  readonly id = "launchpad-pro-mk3";
  readonly name = "Novation Launchpad Pro Mk3";
  protected readonly modelId = 0x0e;
}
