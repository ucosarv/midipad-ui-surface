import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages などのサブパス配信でも相対パスが壊れないようにする
  base: "./",
  resolve: {
    alias: {
      "@ucosarv/midipad-ui-surface": resolve(import.meta.dirname!, "../mod.ts"),
    },
  },
  server: {
    port: 8000,
    fs: {
      // 親ディレクトリのライブラリ本体 (../mod.ts, ../src/) の読み込みを許可
      allow: [".."],
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
