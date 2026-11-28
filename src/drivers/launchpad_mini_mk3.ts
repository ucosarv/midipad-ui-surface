/**
 * Novation Launchpad Mini Mk3 ドライバ（SysEx Model ID: 0x0D / Programmer Mode）
 */

import { NovationMk3DriverBase } from "./novation_mk3_base.ts";

export class LaunchpadMiniMk3Driver extends NovationMk3DriverBase {
  readonly id = "launchpad-mini-mk3";
  readonly name = "Novation Launchpad Mini Mk3";
  protected readonly modelId = 0x0d;
}
