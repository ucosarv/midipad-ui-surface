/**
 * @ucosarv/midipad-ui-surface - 64パッド（可変グリッド対応）MIDI 抽象化レイヤー
 */

// コア型定義
export {
  type BuiltinDriverId,
  type DriverCapabilities,
  type GridSize,
  ledStatesEqual,
  normalizeLedState,
  OFF_LED_STATE,
  PAD_COLORS,
  type PadColor,
  type PadCoord,
  type PadEvent,
  type PadEventListener,
  type PadLedChange,
  type PadLedInput,
  type PadLedMode,
  type PadLedState,
} from "./src/types.ts";

// メインコントローラー & 点滅スケジューラ
export { PadSurface, type PadSurfaceOptions } from "./src/surface.ts";
export {
  type IntervalTimer,
  SoftwareBlinkScheduler,
} from "./src/blink_scheduler.ts";

// デバイス自動判別
export {
  createBuiltinDriver,
  detectDriver,
  type DetectDriverOptions,
  DEVICE_INQUIRY_REQUEST,
  identifyDriverFromInquiryReply,
} from "./src/detector.ts";

// ドライバ関連
export type {
  DriverDisposeOptions,
  PadDeviceDriver,
} from "./src/drivers/driver.ts";
export {
  LAUNCHPAD_PALETTE,
  LINNSTRUMENT_PALETTE,
  PUSH_PALETTE,
} from "./src/drivers/palette.ts";
export {
  coordToProgrammerNote,
  NovationMk3DriverBase,
  programmerNoteToCoord,
} from "./src/drivers/novation_mk3_base.ts";
export { LaunchpadXDriver } from "./src/drivers/launchpad_x.ts";
export { LaunchpadMiniMk3Driver } from "./src/drivers/launchpad_mini_mk3.ts";
export { LaunchpadProMk3Driver } from "./src/drivers/launchpad_pro_mk3.ts";
export {
  type LinnStrumentCalibration,
  LinnStrumentDriverBase,
  type LinnStrumentDriverOptions,
  linnstrumentNoteToCoord,
} from "./src/drivers/linnstrument_base.ts";
export { LinnStrument128Driver } from "./src/drivers/linnstrument_128.ts";
export { LinnStrument200Driver } from "./src/drivers/linnstrument_200.ts";
export {
  AbletonPush3Driver,
  type AbletonPush3DriverOptions,
  coordToPushNote,
  pushNoteToCoord,
} from "./src/drivers/ableton_push_3.ts";
export {
  coordToDrumRackNote,
  type DrumRackDriverOptions,
  DrumRackFallbackDriver,
  drumRackNoteToCoord,
} from "./src/drivers/drum_rack_fallback.ts";

// MIDI トランスポート層
export type {
  MidiInputPort,
  MidiMessageHandler,
  MidiOutputPort,
  MidiPortInfo,
  MidiTransport,
} from "./src/transport/midi_transport.ts";
export {
  type WebMidiAccessLike,
  type WebMidiConnectOptions,
  WebMidiInputAdapter,
  type WebMidiInputLike,
  type WebMidiMessageEventLike,
  WebMidiOutputAdapter,
  type WebMidiOutputLike,
  WebMidiTransport,
} from "./src/transport/web_midi_transport.ts";
export {
  MockMidiTransport,
  type MockMidiTransportOptions,
} from "./src/transport/mock_midi_transport.ts";
