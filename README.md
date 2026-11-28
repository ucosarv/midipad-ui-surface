# midipad-ui-surface (`@ucosarv/midipad-ui-surface`)

64パッド（可変グリッド対応）MIDI コントローラーを UI
盤面として扱うためのゼロ依存 TypeScript 抽象化レイヤーです。\
**左下原点 `(0, 0)`** の統一座標系・共通 11
色カラーパレット・差分一括更新・ソフトウェア点滅エミュレーションを提供します。

`mod.ts` および `src/` 配下は **`Deno.*` や `node:*` に一切依存しない Web 標準
API のみ** で実装されているため、ブラウザ・Deno・Vite 静的サイトからそのまま
`import` して利用できます。

このパッケージはAIによって99%生成されています。

---

## 対応デバイス一覧

| ドライバ ID            | 対象デバイス                          | グリッド | 点滅 (Flash / Pulse) |           実機検証状況           |
| :--------------------- | :------------------------------------ | :------: | :------------------: | :------------------------------: |
| `"launchpad-x"`        | Novation Launchpad X (`02 0C`)        |   8×8    |   ハードウェア対応   |             確認済み             |
| `"launchpad-mini-mk3"` | Novation Launchpad Mini Mk3 (`02 0D`) |   8×8    |   ハードウェア対応   |             確認済み             |
| `"launchpad-pro-mk3"`  | Novation Launchpad Pro Mk3 (`02 0E`)  |   8×8    |   ハードウェア対応   |          未テスト          |
| `"linnstrument-128"`   | Roger Linn LinnStrument 128           |   16×8   |   ソフトウェア点滅   |  確認済み（ChPerRow 正順/逆順）  |
| `"linnstrument-200"`   | Roger Linn LinnStrument (200)         |   25×8   |   ソフトウェア点滅   |          未テスト          |
| `"ableton-push-3"`     | Ableton Push 3 (`00 21 1D`)           |   8×8    |   ソフトウェア点滅   |          未テスト          |
| `"drum-rack"`          | ドラムラック配列フォールバック        |   8×8    |   ソフトウェア点滅   | 確認済み（4×4×4象限 Note 36–99） |

※ドラムラック配列はLaunchpad Xのファクトリーカスタムモード３で確認しました。

---

## 実機テストサイト

Chrome / Edge などの Web MIDI API
対応ブラウザから、インストール不要で実機テストを行える対話式テストサイトを公開しています（GitHub
Pages）。

- **テストサイト URL**: https://ucosarv.github.io/midipad-ui-surface/

---

## 他の Deno + Vite 静的サイトからの導入方法

### 方法 1: GitHub URL から直接 import する（Deno）

利用側プロジェクトの `deno.json` にタグ（またはブランチ）指定で登録します：

```json
{
  "imports": {
    "@ucosarv/midipad-ui-surface": "https://raw.githubusercontent.com/ucosarv/midipad-ui-surface/main/mod.ts"
  }
}
```

### 方法 2: Git サブモジュールやローカル並列フォルダから参照する（Deno + Vite）

```json
// 利用側 deno.json
{
  "imports": {
    "@ucosarv/midipad-ui-surface": "../midipad-ui-surface/mod.ts"
  }
}
```

Vite
開発サーバー（`vite dev`）から親ディレクトリを読み込む場合は、`vite.config.ts`
に `server.fs.allow` を設定してください（`@deno/vite-plugin` を使わない場合は
`resolve.alias` も併記）：

```ts
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "@ucosarv/midipad-ui-surface": resolve(
        import.meta.dirname!,
        "../midipad-ui-surface/mod.ts",
      ),
    },
  },
  server: {
    fs: {
      allow: [".."],
    },
  },
});
```

> **参考実装**: このリポジトリ内の [demo/vite.config.ts](./demo/vite.config.ts)
> がそのまま Deno + Vite からの参照例になっています。

---

## 利用コード例（Web MIDI）

```ts
import {
  LinnStrumentDriverBase,
  PadSurface,
  WebMidiTransport,
} from "@ucosarv/midipad-ui-surface";

// 1. Web MIDI API へ接続（SysEx 拒否時は自動的に通常 MIDI で再取得）
const transport = await WebMidiTransport.request();

// 2. PadSurface を初期化（デフォルトで自動判別＋接続時全消灯）
const surface = await PadSurface.connect(transport, {
  driver: "auto", // "auto" | 各ドライバ ID | カスタム PadDeviceDriver
  clearOnConnect: true,
  clearOnDispose: true,
  restoreModeOnDispose: true,
  blinkIntervalMs: 250,
});

// 3. パッド入力イベントを購読（左下原点 x: 0..width-1, y: 0..height-1）
const unsubscribe = surface.onPadEvent((ev) => {
  console.log(
    `(${ev.x}, ${ev.y}) ${ev.pressed ? "DOWN" : "UP"} vel=${ev.velocity}`,
  );
  surface.setPadImmediate(ev.x, ev.y, ev.pressed ? "cyan" : "off");
});

// 4. 複数パッドの差分一括更新（Launchpad では 1 回の SysEx で送信）
surface.setPad(0, 0, "red");
surface.setPad(1, 0, { color: "yellow", mode: "flash", flashColor: "off" });
surface.setPad(2, 0, { color: "green", mode: "pulse" });
surface.flush();

// 5. LinnStrument の動的キャリブレーション（例: ChPerRow 逆順 Ch8→Ch1）
if (surface.driver instanceof LinnStrumentDriverBase) {
  surface.driver.setCalibration({
    bottomLeftNote: 30,
    rowOffset: 5,
    baseChannel: 7, // 0-indexed（7 = Ch 8）
    channelStep: -1, // 1: 正順, -1: 逆順
  });
}

// 6. 終了時クリーンアップ（点滅停止 → 全消灯 → 元のモードへ復帰）
unsubscribe();
await surface.dispose();
```

---

## 主要 API リファレンス

### 共通カラーパレット（`PadColor`）

`"off" | "white" | "red" | "orange" | "yellow" | "lime" | "green" | "cyan" | "blue" | "magenta" | "pink"`

### 点灯モード（`PadLedMode`）

- `"static"`: 常時点灯
- `"flash"`: 速い点滅（ハードウェア非対応デバイスでは `blinkIntervalMs` 間隔で
  `color` ⇄ `flashColor` を交互点灯）
- `"pulse"`: ゆったりした明滅（ハードウェア非対応デバイスでは
  `blinkIntervalMs * 2` 間隔の遅い点滅でエミュレート）

### `PadSurface` 主なメソッド・プロパティ

- `PadSurface.connect(transport, options?)`:
  ドライバ解決・初期化・全消灯を行い接続
- `surface.gridSize`: `{ width, height }`
- `surface.setPad(x, y, input)` / `surface.fill(input)` / `surface.clear()`:
  内部バッファへ書き込み
- `surface.flush()`: 前回送信済み状態との差分のみデバイスへ送信
- `surface.setPadImmediate(x, y, input)`: 1 パッドを書き込んで即時 `flush()`
- `surface.forceClearAll()`: 差分を無視して全パッドへ強制消灯を送信
- `surface.getPad(x, y)`: 現在の論理 LED 状態を取得
- `surface.onPadEvent(listener)`: パッド押下・離鍵イベント購読（解除関数を返す）
- `surface.dispose()`: タイマー停止・全消灯・モード復帰・リスナー解除

---

## 開発・ビルドコマンド

```powershell
deno task test          # ユニットテスト実行（依存ゼロ・オフライン動作）
deno task check         # ライブラリ本体の型チェック
deno task lint          # リント
deno task demo          # Vite 開発サーバー起動 (http://localhost:8000 / HMR対応)
deno task demo:build    # GitHub Pages 向け静的ビルド (demo/dist/ へ出力)
deno task demo:preview  # ビルド済み demo/dist/ のローカルプレビュー
```

---

## License

[MIT License](./LICENSE)
