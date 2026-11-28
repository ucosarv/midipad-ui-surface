/**
 * midipad-ui-surface 実機テスト用ブラウザアプリケーション
 * Web MIDI API 経由で Launchpad X / Mini Mk3 / LinnStrument 128 / ドラムラック配列をテストします。
 */

import {
  type BuiltinDriverId,
  ledStatesEqual,
  LinnStrumentDriverBase,
  type MidiTransport,
  normalizeLedState,
  PAD_COLORS,
  type PadColor,
  type PadEvent,
  type PadLedMode,
  type PadLedState,
  PadSurface,
  type WebMidiAccessLike,
  WebMidiTransport,
} from "@ucosarv/midipad-ui-surface";
import {
  buildWizardSteps,
  formatTestReportMarkdown,
  type TestReportMetadata,
  type TestStepVerdict,
  type WizardStepDefinition,
  type WizardStepResult,
} from "./wizard.ts";

/** ブラウザ上のプレビュー表示用 CSS カラー */
const CSS_COLOR_MAP: Record<PadColor, string> = {
  off: "#141720",
  white: "#f8fafc",
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#eab308",
  lime: "#84cc16",
  green: "#22c55e",
  cyan: "#06b6d4",
  blue: "#3b82f6",
  magenta: "#d946ef",
  pink: "#ec4899",
};

/** 明るい色で文字が見づらくならないようテキスト色を調整 */
const DARK_TEXT_COLORS = new Set<PadColor>([
  "white",
  "yellow",
  "lime",
  "cyan",
  "green",
]);

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`要素が見つかりません: #${id}`);
  return el;
}

const scanBtn = $("scanBtn") as HTMLButtonElement;
const connectBtn = $("connectBtn") as HTMLButtonElement;
const disconnectBtn = $("disconnectBtn") as HTMLButtonElement;
const inputSelect = $("inputSelect") as HTMLSelectElement;
const outputSelect = $("outputSelect") as HTMLSelectElement;
const driverSelect = $("driverSelect") as HTMLSelectElement;
const modeSelect = $("modeSelect") as HTMLSelectElement;
const flashColorSelect = $("flashColorSelect") as HTMLSelectElement;
const toggleOnPressCheck = $("toggleOnPressCheck") as HTMLInputElement;
const rawMidiCheck = $("rawMidiCheck") as HTMLInputElement;
const patternCornersBtn = $("patternCornersBtn") as HTMLButtonElement;
const patternPaletteBtn = $("patternPaletteBtn") as HTMLButtonElement;
const patternBlinkBtn = $("patternBlinkBtn") as HTMLButtonElement;
const clearBtn = $("clearBtn") as HTMLButtonElement;
const calibrateBtn = $("calibrateBtn") as HTMLButtonElement;
const calibrationBannerEl = $("calibrationBanner");
const clearLogBtn = $("clearLogBtn") as HTMLButtonElement;
const colorPaletteEl = $("colorPalette");
const padGridEl = $("padGrid");
const logBoxEl = $("logBox");
const statusBadgeEl = $("statusBadge");
const sysexBadgeEl = $("sysexBadge");
const driverBadgeEl = $("driverBadge");

// 対話式テストウィザード DOM
const wizardStartBtn = $("wizardStartBtn") as HTMLButtonElement;
const wizardAbortBtn = $("wizardAbortBtn") as HTMLButtonElement;
const wizardStepCardEl = $("wizardStepCard");
const wizardStepTitleEl = $("wizardStepTitle");
const wizardProgressBadgeEl = $("wizardProgressBadge");
const wizardInstructionEl = $("wizardInstruction");
const wizardInputStatusEl = $("wizardInputStatus");
const wizardDisposeActionEl = $("wizardDisposeAction");
const wizardRunDisposeBtn = $("wizardRunDisposeBtn") as HTMLButtonElement;
const wizardQuestionEl = $("wizardQuestion");
const wizardCommentInput = $("wizardCommentInput") as HTMLInputElement;
const wizardPassBtn = $("wizardPassBtn") as HTMLButtonElement;
const wizardFailBtn = $("wizardFailBtn") as HTMLButtonElement;
const wizardSkipBtn = $("wizardSkipBtn") as HTMLButtonElement;
const wizardRetryStepBtn = $("wizardRetryStepBtn") as HTMLButtonElement;
const wizardReportCardEl = $("wizardReportCard");
const wizardFinalNoteInput = $("wizardFinalNoteInput") as HTMLInputElement;
const wizardReportOutput = $("wizardReportOutput") as HTMLTextAreaElement;
const wizardCopyBtn = $("wizardCopyBtn") as HTMLButtonElement;
const wizardDownloadBtn = $("wizardDownloadBtn") as HTMLButtonElement;
const wizardResetBtn = $("wizardResetBtn") as HTMLButtonElement;

let midiAccess: WebMidiAccessLike | null = null;
let surface: PadSurface | null = null;
let selectedColor: PadColor = "cyan";
const cellElements = new Map<string, HTMLButtonElement>();
const logHistory: string[] = [];

/** 対話式テストウィザードの進行状態 */
interface WizardSession {
  active: boolean;
  steps: readonly WizardStepDefinition[];
  stepIndex: number;
  meta: TestReportMetadata;
  results: WizardStepResult[];
  inputPadEvents: PadEvent[];
  inputRawMidi: string[];
  blDown: boolean;
  blUp: boolean;
  trDown: boolean;
  trUp: boolean;
  disposeExecuted: boolean;
  calibrationStatusText: string;
  calibrationDone: boolean;
}
let wizardSession: WizardSession | null = null;

/** LinnStrument 2点キャリブレーション状態 */
let calibrationState:
  | null
  | {
    step: 1 | 2;
    p0Note?: number;
    p0Channel?: number;
  } = null;

function log(message: string, kind: "sys" | "in" | "out" | "err" = "sys") {
  const line = document.createElement("div");
  line.className = `log-line ${kind}`;
  const time = new Date().toLocaleTimeString("ja-JP", { hour12: false });
  const text = `[${time}] ${message}`;
  line.textContent = text;
  logBoxEl.appendChild(line);
  logBoxEl.scrollTop = logBoxEl.scrollHeight;
  logHistory.push(text);
  while (logHistory.length > 200) {
    logHistory.shift();
  }
  while (logBoxEl.childElementCount > 300) {
    logBoxEl.firstElementChild?.remove();
  }
}

function toHex(data: Uint8Array | readonly number[]): string {
  return Array.from(data)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join(" ");
}

/** トランスポートをラップして生 MIDI 送受信ログとキャリブレーション入力をフックする */
function wrapTransportWithLogger(base: MidiTransport): MidiTransport {
  return {
    sysexEnabled: base.sysexEnabled,
    input: {
      info: base.input.info,
      onMessage: (handler) =>
        base.input.onMessage((data, ts) => {
          const hex = toHex(data);
          if (rawMidiCheck.checked) {
            log(`MIDI IN : ${hex}`, "in");
          }
          // ウィザードの Step 5 (入力テスト) 中は生 MIDI を自動記録する
          if (
            wizardSession?.active &&
            wizardSession.steps[wizardSession.stepIndex]?.id === "input" &&
            wizardSession.inputRawMidi.length < 30
          ) {
            wizardSession.inputRawMidi.push(hex);
            renderWizardInputBadges();
          }
          if (calibrationState && handleCalibrationMidi(data)) {
            return;
          }
          handler(data, ts);
        }),
      close: () => base.input.close?.(),
    },
    output: {
      info: base.output.info,
      send: (data) => {
        if (rawMidiCheck.checked) {
          log(`MIDI OUT: ${toHex(data)}`, "out");
        }
        base.output.send(data);
      },
      close: () => base.output.close?.(),
    },
    close: () => base.close?.(),
  };
}

function buildPaletteUI() {
  colorPaletteEl.innerHTML = "";
  flashColorSelect.innerHTML = "";

  for (const color of PAD_COLORS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `swatch${color === selectedColor ? " active" : ""}`;
    btn.dataset.color = color;
    btn.innerHTML = `<span class="dot" style="background:${
      CSS_COLOR_MAP[color]
    }"></span>${color}`;
    btn.addEventListener("click", () => {
      selectedColor = color;
      for (const el of colorPaletteEl.querySelectorAll(".swatch")) {
        el.classList.toggle(
          "active",
          (el as HTMLElement).dataset.color === color,
        );
      }
    });
    colorPaletteEl.appendChild(btn);

    const opt = document.createElement("option");
    opt.value = color;
    opt.textContent = color;
    if (color === "off") opt.selected = true;
    flashColorSelect.appendChild(opt);
  }
}

function rebuildGridUI(width: number, height: number) {
  padGridEl.innerHTML = "";
  cellElements.clear();
  padGridEl.style.gridTemplateColumns = `repeat(${width}, auto)`;
  padGridEl.classList.toggle("wide", width > 8 && width <= 16);
  padGridEl.classList.toggle("ultra-wide", width > 16);

  // 画面上部が y = height - 1、下部が y = 0（左下原点）になるように描画
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pad-cell";
      btn.innerHTML = `<span>${x},${y}</span><span class="mode-tag"></span>`;
      btn.addEventListener("click", () => {
        if (!surface) return;
        const mode = modeSelect.value as PadLedMode;
        const flashColor = flashColorSelect.value as PadColor;
        const desired = normalizeLedState({
          color: selectedColor,
          mode,
          flashColor,
        });
        const current = surface.getPad(x, y);
        // 同じ色・モードが既に点灯しているセルを再クリックしたら off にトグル消灯する
        const next =
          (selectedColor !== "off" && ledStatesEqual(current, desired))
            ? "off"
            : desired;
        surface.setPadImmediate(x, y, next);
        syncAllCellsUI();
      });
      cellElements.set(`${x},${y}`, btn);
      padGridEl.appendChild(btn);
    }
  }
}

function updateCellVisual(x: number, y: number, state: PadLedState) {
  const el = cellElements.get(`${x},${y}`);
  if (!el) return;
  el.style.background = CSS_COLOR_MAP[state.color];
  el.style.color = DARK_TEXT_COLORS.has(state.color)
    ? "#0f172a"
    : "rgba(255,255,255,0.78)";
  const tag = el.querySelector(".mode-tag");
  if (tag) {
    tag.textContent = state.mode === "static" ? "" : state.mode.toUpperCase();
  }
}

function syncAllCellsUI() {
  if (!surface) return;
  const { width, height } = surface.gridSize;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      updateCellVisual(x, y, surface.getPad(x, y));
    }
  }
}

function setConnectedControls(connected: boolean) {
  connectBtn.disabled = connected || !midiAccess;
  disconnectBtn.disabled = !connected;
  patternCornersBtn.disabled = !connected;
  patternPaletteBtn.disabled = !connected;
  patternBlinkBtn.disabled = !connected;
  clearBtn.disabled = !connected;
  inputSelect.disabled = connected || !midiAccess;
  outputSelect.disabled = connected || !midiAccess;
  driverSelect.disabled = connected;

  const isLinn = connected && surface?.driver instanceof LinnStrumentDriverBase;
  calibrateBtn.style.display = isLinn ? "" : "none";
  calibrateBtn.disabled = !isLinn;
  wizardStartBtn.disabled = !connected || Boolean(wizardSession?.active);
  if (!isLinn) {
    calibrationState = null;
    calibrationBannerEl.style.display = "none";
  }
}

/** LinnStrument 2点キャリブレーション用 MIDI キャプチャ */
function handleCalibrationMidi(data: Uint8Array): boolean {
  if (!calibrationState || !surface) return false;
  if (!(surface.driver instanceof LinnStrumentDriverBase)) return false;
  if (data.length < 3) return false;

  const status = data[0]! & 0xf0;
  const channel = data[0]! & 0x0f;
  const note = data[1]!;
  const velocity = data[2]!;

  // Note On (vel > 0) のみキャプチャ（離鍵や CC/PitchBend は無視）
  if (status !== 0x90 || velocity === 0) return true;

  if (calibrationState.step === 1) {
    calibrationState.p0Note = note;
    calibrationState.p0Channel = channel;
    calibrationState.step = 2;
    const msg = `ステップ 2/2: 左下 (0,0) = Ch${
      channel + 1
    } Note ${note} を取得しました。次に 1 つ上の行 (0,1) を 1 回叩いてください。`;
    calibrationBannerEl.textContent = msg;
    if (
      wizardSession?.active &&
      wizardSession.steps[wizardSession.stepIndex]?.id === "calibrate"
    ) {
      wizardSession.calibrationStatusText = msg;
      renderWizardCalibrationBadge();
    }
    log(`キャリブレーション (0,0): Ch${channel + 1}, Note ${note}`, "sys");
    return true;
  }

  const p0Note = calibrationState.p0Note!;
  const p0Channel = calibrationState.p0Channel!;
  const rowOffset = note - p0Note;
  const channelDiff = channel - p0Channel;

  if (channelDiff === 1 || channelDiff === -1) {
    surface.driver.setCalibration({
      bottomLeftNote: p0Note,
      rowOffset,
      baseChannel: p0Channel,
      channelStep: channelDiff,
    });
    const orderLabel = channelDiff === 1 ? "正順 (+1)" : "逆順 (-1)";
    const summary =
      `キャリブレーション完了: bottomLeftNote=${p0Note}, rowOffset=${rowOffset}, baseChannel=Ch${
        p0Channel + 1
      }, ${orderLabel}`;
    calibrationBannerEl.textContent = summary;
    if (wizardSession?.active) {
      wizardSession.meta = collectWizardMetadata();
      wizardSession.calibrationDone = true;
      wizardSession.calibrationStatusText = summary;
      if (wizardSession.steps[wizardSession.stepIndex]?.id === "calibrate") {
        renderWizardCalibrationBadge();
      }
    }
    log(summary, "sys");
  } else {
    surface.driver.setCalibration({
      bottomLeftNote: p0Note,
      rowOffset,
      baseChannel: p0Channel,
      channelStep: 1,
    });
    const warnMsg = `警告: 行チャンネルが連続していません（(0,0)=Ch${
      p0Channel + 1
    }, (0,1)=Ch${
      channel + 1
    }）。LinnStrument 本体の Per-Split Settings → MIDI Mode を「ChPerRow」に設定して再実行してください。`;
    calibrationBannerEl.textContent = warnMsg;
    if (wizardSession?.active) {
      wizardSession.meta = collectWizardMetadata();
      wizardSession.calibrationDone = false;
      wizardSession.calibrationStatusText = warnMsg;
      if (wizardSession.steps[wizardSession.stepIndex]?.id === "calibrate") {
        renderWizardCalibrationBadge();
      }
    }
    log(
      `警告: ChPerRow ではない可能性が高いです（Ch${p0Channel + 1} → Ch${
        channel + 1
      }）。MPE/ChPerNote のままだと行が特定できません。`,
      "err",
    );
  }

  calibrationState = null;
  return true;
}

async function scanMidiPorts() {
  // 多重接続によるリスナー残留を防ぐため、接続中なら先にクリーンに切断する
  if (surface) {
    await disconnectSurface();
  }
  const nav = globalThis.navigator as unknown as {
    requestMIDIAccess?: (
      opts?: { sysex?: boolean },
    ) => Promise<WebMidiAccessLike>;
  };
  if (!nav || typeof nav.requestMIDIAccess !== "function") {
    log(
      "このブラウザは Web MIDI API に対応していません（Chrome / Edge をお使いください）。",
      "err",
    );
    return;
  }

  try {
    try {
      midiAccess = await nav.requestMIDIAccess({ sysex: true });
    } catch {
      log("SysEx 権限が拒否されたため、通常 MIDI モードで接続します。", "err");
      midiAccess = await nav.requestMIDIAccess({ sysex: false });
    }

    sysexBadgeEl.textContent = `SysEx: ${
      midiAccess.sysexEnabled ? "有効" : "無効"
    }`;
    sysexBadgeEl.className = `badge ${
      midiAccess.sysexEnabled ? "connected" : "warn"
    }`;

    const inputs = Array.from(midiAccess.inputs.values());
    const outputs = Array.from(midiAccess.outputs.values());

    inputSelect.innerHTML = "";
    outputSelect.innerHTML = "";

    for (const port of inputs) {
      const opt = document.createElement("option");
      opt.value = port.id;
      opt.textContent = port.name ?? port.id;
      inputSelect.appendChild(opt);
    }
    for (const port of outputs) {
      const opt = document.createElement("option");
      opt.value = port.id;
      opt.textContent = port.name ?? port.id;
      outputSelect.appendChild(opt);
    }

    // Launchpad の MIDI ポート（DAW でない方）または LinnStrument を優先選択
    const preferIndex = (list: { name?: string | null }[]) => {
      const idx = list.findIndex((p) => {
        const n = (p.name ?? "").toLowerCase();
        return (n.includes("launchpad") && !n.includes("daw")) ||
          n.includes("linnstrument");
      });
      return idx >= 0 ? idx : 0;
    };
    if (inputs.length > 0) inputSelect.selectedIndex = preferIndex(inputs);
    if (outputs.length > 0) outputSelect.selectedIndex = preferIndex(outputs);

    log(
      `ポート検出完了: 入力 ${inputs.length} 件 / 出力 ${outputs.length} 件`,
      "sys",
    );
    setConnectedControls(false);
    connectBtn.disabled = inputs.length === 0 || outputs.length === 0;
  } catch (err) {
    log(`MIDI アクセス取得エラー: ${String(err)}`, "err");
  }
}

async function connectSurface() {
  if (!midiAccess) return;
  // 多重接続防止：既存の接続が残っていれば必ず先に dispose する
  if (surface) {
    await disconnectSurface();
  }
  const input = midiAccess.inputs.get(inputSelect.value);
  const output = midiAccess.outputs.get(outputSelect.value);
  if (!input || !output) {
    log("入力ポートと出力ポートの両方を選択してください。", "err");
    return;
  }

  try {
    await input.open?.();
    await output.open?.();
    const baseTransport = new WebMidiTransport(
      input,
      output,
      midiAccess.sysexEnabled,
    );
    const transport = wrapTransportWithLogger(baseTransport);
    const driverOption = driverSelect.value as "auto" | BuiltinDriverId;

    surface = await PadSurface.connect(transport, {
      driver: driverOption,
      restoreModeOnDispose: true,
      clearOnDispose: true,
      blinkIntervalMs: 250,
    });

    const { width, height } = surface.gridSize;
    rebuildGridUI(width, height);

    surface.onPadEvent((ev) => {
      const cell = cellElements.get(`${ev.x},${ev.y}`);
      cell?.classList.toggle("pressed", ev.pressed);
      log(
        `PAD (${ev.x}, ${ev.y}) ${
          ev.pressed ? "DOWN" : "UP  "
        } vel=${ev.velocity}`,
        "in",
      );

      // ウィザード Step (入力テスト) の自動チェック更新
      if (
        wizardSession?.active &&
        wizardSession.steps[wizardSession.stepIndex]?.id === "input"
      ) {
        recordWizardInputEvent(ev);
        return;
      }

      if (ev.pressed && toggleOnPressCheck.checked && surface) {
        const current = surface.getPad(ev.x, ev.y);
        const mode = modeSelect.value as PadLedMode;
        const flashColor = flashColorSelect.value as PadColor;
        const next = current.color === "off"
          ? { color: selectedColor, mode, flashColor }
          : "off";
        surface.setPadImmediate(ev.x, ev.y, next);
        syncAllCellsUI();
      }
    });

    const caps = surface.driver.capabilities;
    statusBadgeEl.textContent = `接続中 (${width}×${height})`;
    statusBadgeEl.className = "badge connected";
    driverBadgeEl.textContent = `Driver: ${surface.driver.name} (${
      caps.hardwareFlash ? "HW点滅" : "SW点滅"
    })`;
    driverBadgeEl.className = "badge connected";

    setConnectedControls(true);
    log(`接続成功: ${surface.driver.name} [${width}x${height}]`, "sys");
  } catch (err) {
    log(`接続エラー: ${String(err)}`, "err");
  }
}

async function disconnectSurface() {
  if (!surface) return;
  try {
    await surface.dispose();
    log("切断しました（全消灯・モード復帰を実行）。", "sys");
  } finally {
    surface = null;
    statusBadgeEl.textContent = "未接続";
    statusBadgeEl.className = "badge";
    driverBadgeEl.textContent = "Driver: -";
    driverBadgeEl.className = "badge";
    setConnectedControls(false);
    rebuildGridUI(8, 8);
  }
}

// パターン送信ヘルパー（ボタン操作・対話式ウィザードの両方から再利用）
function runCornersPattern() {
  if (!surface) return;
  const { width, height } = surface.gridSize;
  surface.clear();
  surface.setPad(0, 0, "red");
  surface.setPad(width - 1, 0, "green");
  surface.setPad(0, height - 1, "blue");
  surface.setPad(width - 1, height - 1, "yellow");
  surface.flush();
  syncAllCellsUI();
  log("パターン送信: 四隅テスト（左下=赤, 右下=緑, 左上=青, 右上=黄）", "sys");
}

function runPalettePattern() {
  if (!surface) return;
  const { width, height } = surface.gridSize;
  surface.clear();
  const colors = PAD_COLORS.filter((c) => c !== "off");
  colors.forEach((color, idx) => {
    const x = idx % width;
    const y = Math.floor(idx / width);
    if (y < height) {
      surface!.setPad(x, y, color);
    }
  });
  surface.flush();
  syncAllCellsUI();
  log("パターン送信: 共通10色パレット一覧", "sys");
}

function runBlinkPattern() {
  if (!surface) return;
  surface.clear();
  const sampleColors: PadColor[] = [
    "red",
    "orange",
    "yellow",
    "green",
    "cyan",
    "blue",
    "magenta",
    "white",
  ];
  sampleColors.forEach((color, x) => {
    if (x < surface!.gridSize.width) {
      surface!.setPad(x, 0, { color, mode: "static" });
      surface!.setPad(x, 1, { color, mode: "flash", flashColor: "off" });
      surface!.setPad(x, 2, { color, mode: "pulse" });
    }
  });
  surface.flush();
  syncAllCellsUI();
  log("パターン送信: y=0 Static / y=1 Flash / y=2 Pulse", "sys");
}

function runInputTargetsPattern() {
  if (!surface) return;
  const { width, height } = surface.gridSize;
  surface.clear();
  surface.setPad(0, 0, "red");
  surface.setPad(width - 1, height - 1, "yellow");
  surface.flush();
  syncAllCellsUI();
  log(
    `入力テスト対象を点灯: 左下 (0,0)=赤 / 右上 (${width - 1},${
      height - 1
    })=黄`,
    "sys",
  );
}

// --- 対話式テスト・レポート作成ウィザード ---

function collectWizardMetadata(): TestReportMetadata {
  if (!surface) throw new Error("未接続状態です。");
  const inputs = midiAccess
    ? Array.from(midiAccess.inputs.values()).map((p) => p.name ?? p.id)
    : [];
  const outputs = midiAccess
    ? Array.from(midiAccess.outputs.values()).map((p) => p.name ?? p.id)
    : [];
  const selectedIn = inputSelect.selectedOptions[0]?.textContent ?? "-";
  const selectedOut = outputSelect.selectedOptions[0]?.textContent ?? "-";

  let calibrationSummary: string | undefined;
  if (surface.driver instanceof LinnStrumentDriverBase) {
    const cal = surface.driver.getCalibration();
    calibrationSummary =
      `bottomLeftNote=${cal.bottomLeftNote}, rowOffset=${cal.rowOffset}, baseChannel=Ch${
        cal.baseChannel + 1
      }, channelStep=${cal.channelStep === 1 ? "+1(正順)" : "-1(逆順)"}`;
  }

  return {
    timestampIso: new Date().toISOString(),
    userAgent: globalThis.navigator?.userAgent ?? "unknown",
    sysexEnabled: midiAccess?.sysexEnabled ?? false,
    driverSpec: driverSelect.value,
    detectedDriverId: surface.driver.id,
    detectedDriverName: surface.driver.name,
    gridSize: { ...surface.gridSize },
    selectedInputPort: selectedIn,
    selectedOutputPort: selectedOut,
    availableInputPorts: inputs,
    availableOutputPorts: outputs,
    calibrationSummary,
  };
}

function renderWizardInputBadges() {
  if (!wizardSession) return;
  const { width, height } = wizardSession.meta.gridSize;
  const blOk = wizardSession.blDown && wizardSession.blUp;
  const trOk = wizardSession.trDown && wizardSession.trUp;
  wizardInputStatusEl.innerHTML = `
    <span class="badge ${blOk ? "connected" : ""}">
      ${blOk ? "✓" : "…"} 左下 (0,0) DOWN:${
    wizardSession.blDown ? "OK" : "-"
  } UP:${wizardSession.blUp ? "OK" : "-"}
    </span>
    <span class="badge ${trOk ? "connected" : ""}">
      ${trOk ? "✓" : "…"} 右上 (${width - 1},${height - 1}) DOWN:${
    wizardSession.trDown ? "OK" : "-"
  } UP:${wizardSession.trUp ? "OK" : "-"}
    </span>
    <span class="badge">受信 PadEvent: ${wizardSession.inputPadEvents.length} / 生MIDI: ${wizardSession.inputRawMidi.length}</span>
  `;
}

function recordWizardInputEvent(ev: PadEvent) {
  if (!wizardSession) return;
  wizardSession.inputPadEvents.push(ev);
  const { width, height } = wizardSession.meta.gridSize;
  if (ev.x === 0 && ev.y === 0) {
    if (ev.pressed) wizardSession.blDown = true;
    else wizardSession.blUp = true;
  } else if (ev.x === width - 1 && ev.y === height - 1) {
    if (ev.pressed) wizardSession.trDown = true;
    else wizardSession.trUp = true;
  }
  renderWizardInputBadges();
}

function renderWizardCalibrationBadge() {
  if (!wizardSession) return;
  wizardInputStatusEl.innerHTML = `
    <span class="badge ${wizardSession.calibrationDone ? "connected" : "warn"}">
      ${
    wizardSession.calibrationDone ? "✓" : "…"
  } ${wizardSession.calibrationStatusText}
    </span>
  `;
}

function runCalibrationTargetsPattern() {
  if (!surface || !(surface.driver instanceof LinnStrumentDriverBase)) return;
  surface.clear();
  surface.setPad(0, 0, "red");
  surface.setPad(0, 1, "blue");
  surface.flush();
  syncAllCellsUI();
  calibrationState = { step: 1 };
  if (wizardSession) {
    wizardSession.calibrationDone = false;
    wizardSession.calibrationStatusText =
      "待機中: 左下 (0,0)（赤）を 1 回叩いてください。";
    renderWizardCalibrationBadge();
  }
  log(
    "キャリブレーション開始: 左下 (0,0)=赤 → 1つ上の行 (0,1)=青 の順に叩いてください。",
    "sys",
  );
}

function executeCurrentWizardStepAction() {
  if (!wizardSession) return;
  const step = wizardSession.steps[wizardSession.stepIndex];
  if (!step) return;

  switch (step.id) {
    case "calibrate":
      runCalibrationTargetsPattern();
      break;
    case "connect":
      calibrationState = null;
      surface?.forceClearAll();
      syncAllCellsUI();
      break;
    case "corners":
      runCornersPattern();
      break;
    case "palette":
      runPalettePattern();
      break;
    case "blink":
      runBlinkPattern();
      break;
    case "input":
      runInputTargetsPattern();
      break;
    case "dispose":
      break;
  }
}

function renderWizardStep() {
  if (!wizardSession) return;
  const step = wizardSession.steps[wizardSession.stepIndex];
  if (!step) {
    finishWizard();
    return;
  }

  wizardStepCardEl.style.display = "block";
  wizardReportCardEl.style.display = "none";
  wizardAbortBtn.style.display = "";
  wizardStartBtn.disabled = true;

  wizardStepTitleEl.textContent = step.title;
  wizardProgressBadgeEl.textContent = `ステップ ${
    wizardSession.stepIndex + 1
  } / ${wizardSession.steps.length}`;
  wizardInstructionEl.textContent = step.instruction;
  wizardQuestionEl.textContent = step.question;
  wizardCommentInput.value = "";

  const isCalibrateStep = step.id === "calibrate";
  const isInputStep = step.id === "input";
  const isDisposeStep = step.id === "dispose";
  wizardInputStatusEl.style.display = (isInputStep || isCalibrateStep)
    ? "flex"
    : "none";
  wizardDisposeActionEl.style.display = isDisposeStep ? "block" : "none";
  wizardRetryStepBtn.style.display =
    (isCalibrateStep || step.id === "corners" || step.id === "palette" ||
        step.id === "blink" || step.id === "input")
      ? ""
      : "none";
  wizardRetryStepBtn.textContent = isCalibrateStep
    ? "座標合わせをやり直す"
    : "パターン再送信";
  wizardRunDisposeBtn.disabled = wizardSession.disposeExecuted || !surface;

  if (isInputStep) {
    renderWizardInputBadges();
  }

  executeCurrentWizardStepAction();
}

function updateWizardReportText() {
  if (!wizardSession) return;
  const md = formatTestReportMarkdown({
    meta: wizardSession.meta,
    results: wizardSession.results,
    inputStepPadEvents: wizardSession.inputPadEvents,
    inputStepRawMidi: wizardSession.inputRawMidi,
    recentLogs: logHistory,
    testerNote: wizardFinalNoteInput.value,
  });
  wizardReportOutput.value = md;
}

function finishWizard() {
  if (!wizardSession) return;
  wizardSession.active = false;
  wizardStepCardEl.style.display = "none";
  wizardAbortBtn.style.display = "none";
  wizardReportCardEl.style.display = "block";
  wizardStartBtn.disabled = !surface;
  updateWizardReportText();
  log("対話式テストが完了し、Markdown レポートを生成しました。", "sys");
}

function recordWizardVerdict(verdict: TestStepVerdict) {
  if (!wizardSession) return;
  const step = wizardSession.steps[wizardSession.stepIndex];
  if (!step) return;

  if (step.id === "calibrate") {
    calibrationState = null;
  }

  wizardSession.results.push({
    stepId: step.id,
    title: step.title,
    verdict,
    comment: wizardCommentInput.value.trim(),
  });
  wizardSession.stepIndex += 1;
  renderWizardStep();
}

function startWizard() {
  if (!surface) return;
  const isLinn = surface.driver instanceof LinnStrumentDriverBase;
  wizardSession = {
    active: true,
    steps: buildWizardSteps(isLinn),
    stepIndex: 0,
    meta: collectWizardMetadata(),
    results: [],
    inputPadEvents: [],
    inputRawMidi: [],
    blDown: false,
    blUp: false,
    trDown: false,
    trUp: false,
    disposeExecuted: false,
    calibrationStatusText: "",
    calibrationDone: false,
  };
  wizardFinalNoteInput.value = "";
  log("対話式テスト・レポート作成モードを開始しました。", "sys");
  renderWizardStep();
}

function abortWizard() {
  calibrationState = null;
  wizardSession = null;
  wizardStepCardEl.style.display = "none";
  wizardReportCardEl.style.display = "none";
  wizardAbortBtn.style.display = "none";
  wizardStartBtn.disabled = !surface;
  log("対話式テストを終了しました。", "sys");
}

// テストパターンボタン
patternCornersBtn.addEventListener("click", runCornersPattern);
patternPaletteBtn.addEventListener("click", runPalettePattern);
patternBlinkBtn.addEventListener("click", runBlinkPattern);

// ウィザードボタン
wizardStartBtn.addEventListener("click", startWizard);
wizardAbortBtn.addEventListener("click", abortWizard);
wizardResetBtn.addEventListener("click", abortWizard);
wizardPassBtn.addEventListener("click", () => recordWizardVerdict("pass"));
wizardFailBtn.addEventListener("click", () => recordWizardVerdict("fail"));
wizardSkipBtn.addEventListener("click", () => recordWizardVerdict("skip"));
wizardRetryStepBtn.addEventListener("click", executeCurrentWizardStepAction);
wizardRunDisposeBtn.addEventListener("click", async () => {
  if (!wizardSession) return;
  await disconnectSurface();
  wizardSession.disposeExecuted = true;
  wizardRunDisposeBtn.disabled = true;
});
wizardFinalNoteInput.addEventListener("input", updateWizardReportText);
wizardCopyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(wizardReportOutput.value);
    const prev = wizardCopyBtn.textContent;
    wizardCopyBtn.textContent = "コピーしました！";
    setTimeout(() => {
      wizardCopyBtn.textContent = prev;
    }, 1500);
  } catch {
    wizardReportOutput.select();
    log(
      "クリップボードへの自動コピーに失敗しました。テキストエリアから手動でコピーしてください。",
      "err",
    );
  }
});
wizardDownloadBtn.addEventListener("click", () => {
  if (!wizardSession) return;
  const dateStr = wizardSession.meta.timestampIso.slice(0, 10).replaceAll(
    "-",
    "",
  );
  const filename =
    `midipad-ui-surface-report-${wizardSession.meta.detectedDriverId}-${dateStr}.md`;
  const blob = new Blob([wizardReportOutput.value], {
    type: "text/markdown; charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
});

clearBtn.addEventListener("click", () => {
  if (!surface) return;
  surface.forceClearAll();
  syncAllCellsUI();
  log("全消灯 (Clear) を強制送信しました。", "sys");
});

calibrateBtn.addEventListener("click", () => {
  if (!surface || !(surface.driver instanceof LinnStrumentDriverBase)) return;
  calibrationState = { step: 1 };
  calibrationBannerEl.style.display = "block";
  calibrationBannerEl.textContent =
    "ステップ 1/2: LinnStrument の左下パッド (0,0) を 1 回叩いてください。";
  log("LinnStrument 2点キャリブレーションを開始しました。", "sys");
});

scanBtn.addEventListener("click", () => void scanMidiPorts());
connectBtn.addEventListener("click", () => void connectSurface());
disconnectBtn.addEventListener("click", () => void disconnectSurface());
clearLogBtn.addEventListener("click", () => {
  logBoxEl.innerHTML = "";
});

// 初期 UI 構築
buildPaletteUI();
rebuildGridUI(8, 8);
log("「MIDI ポートをスキャン」ボタンを押して実機を接続してください。", "sys");
