/**
 * 共通カラーパレット（PadColor）から各ハードウェア固有のカラーコードへのマッピング
 */

import type { PadColor } from "../types.ts";

/**
 * Novation Launchpad（X / Mini Mk3 / Pro Mk3 共通）の 128 色パレット番号
 * SysEx LED Lighting (Type 0/1/2) および Note On ベロシティ送信の両方で使用可能です。
 */
export const LAUNCHPAD_PALETTE: Readonly<Record<PadColor, number>> = Object
  .freeze({
    off: 0,
    white: 3,
    red: 5,
    orange: 9,
    yellow: 13,
    lime: 17,
    green: 21,
    cyan: 37,
    blue: 45,
    magenta: 53,
    pink: 57,
  });

/**
 * Roger Linn Design LinnStrument（CC 22）のカラーコード（128 / 200 共通）
 */
export const LINNSTRUMENT_PALETTE: Readonly<Record<PadColor, number>> = Object
  .freeze({
    off: 7,
    white: 8,
    red: 1,
    orange: 9,
    yellow: 2,
    lime: 10,
    green: 3,
    cyan: 4,
    blue: 5,
    magenta: 6,
    pink: 11,
  });

/**
 * Ableton Push 2 / Push 3 デフォルトカラーパレットのインデックス（0–127）
 * User Mode で Note On ベロシティとして送信します。
 */
export const PUSH_PALETTE: Readonly<Record<PadColor, number>> = Object.freeze({
  off: 0,
  white: 122,
  red: 127,
  orange: 3,
  yellow: 8,
  lime: 12,
  green: 126,
  cyan: 15,
  blue: 125,
  magenta: 22,
  pink: 25,
});
