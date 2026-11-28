import assert from "node:assert/strict";
import {
  buildWizardSteps,
  formatTestReportMarkdown,
  WIZARD_STEPS,
} from "../demo/wizard.ts";

Deno.test("ウィザードステップ構築: LinnStrument のみ状態確認の直後(2番目)に座標合わせが入る", () => {
  const normalSteps = buildWizardSteps(false);
  assert.equal(normalSteps.length, 6);
  assert.equal(normalSteps[0]!.id, "connect");

  const linnSteps = buildWizardSteps(true);
  assert.equal(linnSteps.length, 7);
  assert.equal(linnSteps[0]!.id, "connect");
  assert.ok(linnSteps[0]!.title.startsWith("1."));
  assert.equal(linnSteps[1]!.id, "calibrate");
  assert.ok(linnSteps[1]!.title.startsWith("2."));
  assert.equal(linnSteps[2]!.id, "corners");
  assert.ok(linnSteps[2]!.title.startsWith("3."));
  assert.ok(linnSteps[6]!.title.startsWith("7."));
});

Deno.test("対話式テストレポート: Markdown フォーマットとサマリー集計", () => {
  assert.equal(WIZARD_STEPS.length, 6);

  const md = formatTestReportMarkdown({
    meta: {
      timestampIso: "2026-11-28T08:00:00.000Z",
      userAgent: "Chrome/130",
      sysexEnabled: true,
      driverSpec: "auto",
      detectedDriverId: "ableton-push-3",
      detectedDriverName: "Ableton Push 3",
      gridSize: { width: 8, height: 8 },
      selectedInputPort: "Ableton Push 3 User Port",
      selectedOutputPort: "Ableton Push 3 User Port",
      availableInputPorts: [
        "Ableton Push 3 Live Port",
        "Ableton Push 3 User Port",
      ],
      availableOutputPorts: [
        "Ableton Push 3 Live Port",
        "Ableton Push 3 User Port",
      ],
    },
    results: [
      {
        stepId: "connect",
        title: WIZARD_STEPS[0]!.title,
        verdict: "pass",
        comment: "",
      },
      {
        stepId: "corners",
        title: WIZARD_STEPS[1]!.title,
        verdict: "fail",
        comment: "左上が暗め | 要確認",
      },
      {
        stepId: "palette",
        title: WIZARD_STEPS[2]!.title,
        verdict: "skip",
        comment: "",
      },
    ],
    inputStepPadEvents: [
      { x: 0, y: 0, pressed: true, velocity: 100, timestamp: 1 },
      { x: 0, y: 0, pressed: false, velocity: 0, timestamp: 2 },
    ],
    inputStepRawMidi: ["90 24 64", "80 24 00"],
    recentLogs: ["[17:00:00] 接続成功: Ableton Push 3 [8x8]"],
    testerNote: "コントロールモードで確認しました。",
  });

  assert.ok(md.includes("# midipad-ui-surface 実機テストレポート"));
  assert.ok(md.includes("`auto` → `ableton-push-3` (Ableton Push 3)"));
  assert.ok(md.includes("PASS: 1 / FAIL: 1 / SKIP: 1"));
  // パイプ記号が Markdown テーブル用にエスケープされていること
  assert.ok(md.includes("左上が暗め \\| 要確認"));
  assert.ok(md.includes("(0, 0) DOWN vel=100"));
  assert.ok(md.includes("90 24 64"));
  assert.ok(md.includes("コントロールモードで確認しました。"));
});
