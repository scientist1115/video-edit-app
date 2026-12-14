// Line-box ratio per font face ((winAscent + winDescent) / unitsPerEm), the
// metric libass uses. Generated from the TTF files by scripts/gen-font-metrics.ts.
import { FONT_METRICS } from "./fontMetrics.data";
export function faceRatio(family: string, weight: number): number {
  return FONT_METRICS[`${family}|${weight}`] ?? FONT_METRICS[Object.keys(FONT_METRICS).find((k) => k.startsWith(family + "|")) ?? ""] ?? 1.25;
}
