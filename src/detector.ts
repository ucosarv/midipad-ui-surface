/**
 * MIDI デバイス自動判別（Universal Device Inquiry + ポート名判別）およびドライバ解決モジュール
 * 判別できない場合や SysEx 非対応環境では安全にドラムラック配列へフォールバックします。
 */

import {
  AbletonPush3Driver,
  type AbletonPush3DriverOptions,
} from "./drivers/ableton_push_3.ts";
import type { PadDeviceDriver } from "./drivers/driver.ts";
import {
  type DrumRackDriverOptions,
  DrumRackFallbackDriver,
} from "./drivers/drum_rack_fallback.ts";
import { LaunchpadMiniMk3Driver } from "./drivers/launchpad_mini_mk3.ts";
import { LaunchpadProMk3Driver } from "./drivers/launchpad_pro_mk3.ts";
import { LaunchpadXDriver } from "./drivers/launchpad_x.ts";
import {
  LinnStrument128Driver,
  type LinnStrumentDriverOptions,
} from "./drivers/linnstrument_128.ts";
import { LinnStrument200Driver } from "./drivers/linnstrument_200.ts";
import type { MidiTransport } from "./transport/midi_transport.ts";
import type { BuiltinDriverId } from "./types.ts";

/** Universal Device Inquiry リクエスト（F0 7E 7F 06 01 F7） */
export const DEVICE_INQUIRY_REQUEST: Uint8Array = Uint8Array.from([
  0xf0,
  0x7e,
  0x7f,
  0x06,
  0x01,
  0xf7,
]);

/** 自動判別オプション */
export interface DetectDriverOptions {
  /** Device Inquiry の応答待ちタイムアウト（ミリ秒、デフォルト: 300） */
  readonly inquiryTimeoutMs?: number;
  /** フォールバック時に DrumRackFallbackDriver へ渡す設定 */
  readonly drumRackOptions?: DrumRackDriverOptions;
  /** LinnStrument 128 / 200 選択時に渡す設定 */
  readonly linnstrumentOptions?: LinnStrumentDriverOptions;
  /** Ableton Push 3 選択時に渡す設定 */
  readonly push3Options?: AbletonPush3DriverOptions;
}

/**
 * 組み込みドライバ ID からドライバインスタンスを生成する
 */
export function createBuiltinDriver(
  id: BuiltinDriverId,
  drumRackOptions?: DrumRackDriverOptions,
  linnstrumentOptions?: LinnStrumentDriverOptions,
  push3Options?: AbletonPush3DriverOptions,
): PadDeviceDriver {
  switch (id) {
    case "launchpad-x":
      return new LaunchpadXDriver();
    case "launchpad-mini-mk3":
      return new LaunchpadMiniMk3Driver();
    case "launchpad-pro-mk3":
      return new LaunchpadProMk3Driver();
    case "linnstrument-128":
      return new LinnStrument128Driver(linnstrumentOptions);
    case "linnstrument-200":
      return new LinnStrument200Driver(linnstrumentOptions);
    case "ableton-push-3":
      return new AbletonPush3Driver(push3Options);
    case "drum-rack":
      return new DrumRackFallbackDriver(drumRackOptions);
  }
}

/**
 * Universal Device Inquiry 応答バイト列を解析し、対応する組み込みドライバ ID を返す
 * 該当する機種がなければ null を返します。
 *
 * Identity Reply フォーマット:
 * F0 7E <devId> 06 02 <mfr0> <mfr1> <mfr2> <familyLsb> <familyMsb> ... F7
 */
export function identifyDriverFromInquiryReply(
  data: Uint8Array,
): BuiltinDriverId | null {
  if (data.length < 11) return null;
  if (
    data[0] !== 0xf0 ||
    data[1] !== 0x7e ||
    data[3] !== 0x06 ||
    data[4] !== 0x02
  ) {
    return null;
  }

  // Novation 拡張メーカー ID: 00 20 29
  if (data[5] === 0x00 && data[6] === 0x20 && data[7] === 0x29) {
    const familyLsb = data[8];
    const familyMsb = data[9];

    // Launchpad X: family 03 01 (App) / 03 11 (Bootloader)
    if (familyLsb === 0x03 && (familyMsb === 0x01 || familyMsb === 0x11)) {
      return "launchpad-x";
    }
    // Launchpad Mini Mk3: family 13 01 (App) / 13 11 (Bootloader)
    if (familyLsb === 0x13 && (familyMsb === 0x01 || familyMsb === 0x11)) {
      return "launchpad-mini-mk3";
    }
    // Launchpad Pro Mk3: family 23 01 (App) / 23 11 (Bootloader)
    if (familyLsb === 0x23 && (familyMsb === 0x01 || familyMsb === 0x11)) {
      return "launchpad-pro-mk3";
    }
  }

  // Ableton 拡張メーカー ID: 00 21 1D
  if (data[5] === 0x00 && data[6] === 0x21 && data[7] === 0x1d) {
    return "ableton-push-3";
  }

  return null;
}

/**
 * トランスポート上の接続デバイスを自動判別し、最適な PadDeviceDriver を返す
 * - ポート名で LinnStrument (128 / 200) または Push 3 を検出できる場合は優先選択
 * - SysEx 無効環境: DrumRackFallbackDriver へフォールバック
 * - Device Inquiry 応答あり: 一致する Launchpad / Push 3 ドライバを返す
 * - タイムアウト / 未知のデバイス: DrumRackFallbackDriver へフォールバック
 */
export async function detectDriver(
  transport: MidiTransport,
  options: DetectDriverOptions = {},
): Promise<PadDeviceDriver> {
  const portNames = `${transport.input.info.name} ${transport.output.info.name}`
    .toLowerCase();

  // LinnStrument は SysEx 不要で CC 20/21/22 制御可能なため、ポート名で判別
  if (portNames.includes("linnstrument")) {
    if (portNames.includes("200")) {
      return new LinnStrument200Driver(options.linnstrumentOptions);
    }
    return new LinnStrument128Driver(options.linnstrumentOptions);
  }

  // Push 3 のポート名が明示されている場合（SysEx 無効時はモード切替なしで動作）
  if (portNames.includes("push 3")) {
    return new AbletonPush3Driver({
      sendModeSwitchSysEx: transport.sysexEnabled,
      ...options.push3Options,
    });
  }

  if (!transport.sysexEnabled) {
    return new DrumRackFallbackDriver(options.drumRackOptions);
  }

  const timeoutMs = options.inquiryTimeoutMs ?? 300;

  const detectedId = await new Promise<BuiltinDriverId | null>((resolve) => {
    let settled = false;
    const finish = (result: BuiltinDriverId | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      resolve(result);
    };

    const unsubscribe = transport.input.onMessage((data) => {
      const id = identifyDriverFromInquiryReply(data);
      if (id !== null) {
        finish(id);
      }
    });

    const timer = setTimeout(() => finish(null), timeoutMs);

    // リスナー登録後に Device Inquiry を送信（同期応答するモックにも対応）
    transport.output.send(DEVICE_INQUIRY_REQUEST);
  });

  if (detectedId !== null) {
    return createBuiltinDriver(
      detectedId,
      options.drumRackOptions,
      options.linnstrumentOptions,
      options.push3Options,
    );
  }

  return new DrumRackFallbackDriver(options.drumRackOptions);
}
