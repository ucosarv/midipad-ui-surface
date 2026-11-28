/**
 * 実機テスター向けの対話式テストウィザード定義および Markdown レポート生成モジュール
 */

import type { GridSize, PadEvent } from "../mod.ts";

/** 各テストステップの判定ステータス */
export type TestStepVerdict = "pass" | "fail" | "skip";

/** テストステップの定義 */
export interface WizardStepDefinition {
  readonly id:
    | "calibrate"
    | "connect"
    | "corners"
    | "palette"
    | "blink"
    | "input"
    | "dispose";
  readonly title: string;
  readonly instruction: string;
  readonly question: string;
}

/** 1 ステップ分のテスト結果 */
export interface WizardStepResult {
  readonly stepId: WizardStepDefinition["id"];
  readonly title: string;
  readonly verdict: TestStepVerdict;
  readonly comment: string;
  /** Step 5（入力テスト）などで自動収集した補足データ */
  readonly details?: readonly string[];
}

/** レポート全体のメタ情報 */
export interface TestReportMetadata {
  readonly timestampIso: string;
  readonly userAgent: string;
  readonly sysexEnabled: boolean;
  readonly driverSpec: string;
  readonly detectedDriverId: string;
  readonly detectedDriverName: string;
  readonly gridSize: GridSize;
  readonly selectedInputPort: string;
  readonly selectedOutputPort: string;
  readonly availableInputPorts: readonly string[];
  readonly availableOutputPorts: readonly string[];
  readonly calibrationSummary?: string;
}

/** Markdown レポート生成入力 */
export interface TestReportData {
  readonly meta: TestReportMetadata;
  readonly results: readonly WizardStepResult[];
  readonly inputStepPadEvents: readonly PadEvent[];
  readonly inputStepRawMidi: readonly string[];
  readonly recentLogs: readonly string[];
  readonly testerNote: string;
}

/** 対話式テストの 6 ステップ定義 */
export const WIZARD_STEPS: readonly WizardStepDefinition[] = [
  {
    id: "connect",
    title: "1. 接続・自動判別・初期全消灯",
    instruction:
      "現在の接続状態（ドライバ名・グリッドサイズ）と実機の LED を確認してください。",
    question:
      "接続した実機の機種名と合っており、接続直後に全パッドが消灯しましたか？",
  },
  {
    id: "corners",
    title: "2. 四隅 LED 点灯テスト（原点・向き確認）",
    instruction:
      "実機の四隅へテストパターンを自動送信しました（左下=赤 / 右下=緑 / 左上=青 / 右上=黄）。",
    question:
      "実機の四隅が「左下=赤 / 右下=緑 / 左上=青 / 右上=黄」の位置と色で点灯しましたか？",
  },
  {
    id: "palette",
    title: "3. 共通 10 色パレット発色テスト",
    instruction:
      "共通パレットの 10 色（白・赤・橙・黄・ライム・緑・シアン・青・マゼンタ・ピンク）を自動送信しました。",
    question: "10 色すべてが点灯し、おおよそ区別できる色味で表示されましたか？",
  },
  {
    id: "blink",
    title: "4. 点滅 (Flash) / 明滅 (Pulse) テスト",
    instruction:
      "下から 1 行目=常時点灯 (Static)、2 行目=速い点滅 (Flash)、3 行目=遅い点滅または明滅 (Pulse) を自動送信しました。",
    question:
      "1 行目の常時点灯、2 行目の Flash、3 行目の Pulse の 3 種類が視覚的に区別できましたか？",
  },
  {
    id: "input",
    title: "5. パッド入力テスト（左下・右上）",
    instruction:
      "実機の「左下（赤）」と「右上（黄）」をそれぞれ 1 回ずつ押して離してください。受信した座標と生 MIDI を自動記録します。",
    question:
      "左下 (0,0) と右上 (最大座標) の押下・離鍵が正しく検出されましたか？",
  },
  {
    id: "dispose",
    title: "6. 切断 (dispose) クリーンアップテスト",
    instruction:
      "「切断を実行」ボタンを押して dispose() を実行し、実機の状態を確認してください。",
    question:
      "切断後に全 LED が消灯し、実機が元のモード（Live モードや本体の Note Lights 等）に戻りましたか？",
  },
] as const;

/** LinnStrument 用の先頭キャリブレーションステップ定義 */
const LINNSTRUMENT_CALIBRATE_STEP = {
  id: "calibrate" as const,
  baseTitle: "LinnStrument 座標合わせ（2点キャリブレーション）",
  instruction:
    "実機の「左下 (0,0)（赤）」→「1つ上の行 (0,1)（青）」の順に 1 回ずつ叩いてください（ChPerRow の正順・逆順も自動判別します）。",
  question:
    "キャリブレーションが正常に完了しましたか？（既に設定済みの場合はスキップできます）",
};

/**
 * デバイス種別に応じたウィザードステップ一覧を生成する
 * LinnStrument の場合は「1. 接続・初期全消灯確認」の直後（2番目）に
 * 「座標合わせ」ステップを挿入し、番号を振り直します。
 */
export function buildWizardSteps(
  isLinnStrument: boolean,
): readonly WizardStepDefinition[] {
  if (!isLinnStrument) {
    return WIZARD_STEPS;
  }
  const [connectStep, ...restSteps] = WIZARD_STEPS;
  return [
    connectStep!,
    {
      id: LINNSTRUMENT_CALIBRATE_STEP.id,
      title: `2. ${LINNSTRUMENT_CALIBRATE_STEP.baseTitle}`,
      instruction: LINNSTRUMENT_CALIBRATE_STEP.instruction,
      question: LINNSTRUMENT_CALIBRATE_STEP.question,
    },
    ...restSteps.map((step, idx) => ({
      ...step,
      title: step.title.replace(/^\d+\./, `${idx + 3}.`),
    })),
  ];
}

/** 判定ステータスを Markdown 用の絵文字・ラベルへ変換する */
function formatVerdict(verdict: TestStepVerdict): string {
  switch (verdict) {
    case "pass":
      return "PASS";
    case "fail":
      return "FAIL";
    case "skip":
      return "SKIP";
  }
}

/**
 * 対話式テスト結果から共有しやすい Markdown レポート文字列を生成する
 */
export function formatTestReportMarkdown(data: TestReportData): string {
  const { meta, results, inputStepPadEvents, inputStepRawMidi, recentLogs } =
    data;
  const passCount = results.filter((r) => r.verdict === "pass").length;
  const failCount = results.filter((r) => r.verdict === "fail").length;
  const skipCount = results.filter((r) => r.verdict === "skip").length;

  const lines: string[] = [
    "# midipad-ui-surface 実機テストレポート",
    "",
    "## 環境・デバイス情報",
    `- **テスト日時**: ${meta.timestampIso}`,
    `- **ドライバ指定 / 検出結果**: \`${meta.driverSpec}\` → \`${meta.detectedDriverId}\` (${meta.detectedDriverName})`,
    `- **グリッドサイズ**: ${meta.gridSize.width} × ${meta.gridSize.height}`,
    `- **Web MIDI SysEx**: ${meta.sysexEnabled ? "有効" : "無効"}`,
    `- **選択ポート (IN / OUT)**: \`${meta.selectedInputPort}\` / \`${meta.selectedOutputPort}\``,
  ];

  if (meta.calibrationSummary) {
    lines.push(`- **キャリブレーション**: ${meta.calibrationSummary}`);
  }

  lines.push(
    `- **ブラウザ**: ${meta.userAgent}`,
    `- **検出済み入力ポート一覧**: ${
      meta.availableInputPorts.length > 0
        ? meta.availableInputPorts.map((p) => `\`${p}\``).join(", ")
        : "なし"
    }`,
    `- **検出済み出力ポート一覧**: ${
      meta.availableOutputPorts.length > 0
        ? meta.availableOutputPorts.map((p) => `\`${p}\``).join(", ")
        : "なし"
    }`,
    "",
    `## テスト結果サマリー（PASS: ${passCount} / FAIL: ${failCount} / SKIP: ${skipCount}）`,
    "",
    "| 項目 | 判定 | コメント |",
    "| :--- | :---: | :--- |",
  );

  for (const r of results) {
    const safeComment = (r.comment.trim() || "-").replaceAll("|", "\\|")
      .replaceAll("\n", " ");
    lines.push(
      `| ${r.title} | **${formatVerdict(r.verdict)}** | ${safeComment} |`,
    );
  }

  if (data.testerNote.trim()) {
    lines.push("", "## テスター自由記述メモ", "", data.testerNote.trim());
  }

  lines.push("", "## Step 5 入力テスト記録");
  if (inputStepPadEvents.length > 0) {
    lines.push(
      "",
      "### 検出された PadEvent",
      "```text",
      ...inputStepPadEvents.map(
        (ev) =>
          `(${ev.x}, ${ev.y}) ${
            ev.pressed ? "DOWN" : "UP  "
          } vel=${ev.velocity}`,
      ),
      "```",
    );
  } else {
    lines.push("- 検出された PadEvent なし");
  }

  if (inputStepRawMidi.length > 0) {
    lines.push(
      "",
      "### Step 5 中に受信した生 MIDI（最大 30 件）",
      "```text",
      ...inputStepRawMidi.slice(0, 30),
      "```",
    );
  }

  if (recentLogs.length > 0) {
    lines.push(
      "",
      "## 直近ログ抜粋",
      "```text",
      ...recentLogs.slice(-30),
      "```",
    );
  }

  return lines.join("\n") + "\n";
}
