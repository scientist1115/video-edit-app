// Cover-fit + zoom + focus crop. The same math positions the <video> element in
// the preview and builds the scale/crop filter for FFmpeg.
export interface FrameRect {
  scaledW: number;
  scaledH: number;
  offsetX: number; // how far the scaled frame is shifted left (crop x)
  offsetY: number;
}

export function computeFraming(
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  zoom: number,
  focusX: number,
  focusY: number,
): FrameRect {
  const s = Math.max(outW / srcW, outH / srcH) * Math.max(1, zoom);
  const scaledW = srcW * s;
  const scaledH = srcH * s;
  const offsetX = (scaledW - outW) * clamp01(focusX);
  const offsetY = (scaledH - outH) * clamp01(focusY);
  return { scaledW, scaledH, offsetX, offsetY };
}

export function clamp01(n: number) {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0.5));
}

export const ASPECTS: Record<string, { w: number; h: number; label: string }> = {
  "9:16": { w: 1080, h: 1920, label: "9:16 세로 (쇼츠·릴스·틱톡)" },
  "16:9": { w: 1920, h: 1080, label: "16:9 가로 (유튜브)" },
  "1:1": { w: 1080, h: 1080, label: "1:1 정사각형" },
  "4:5": { w: 1080, h: 1350, label: "4:5 피드" },
};

export function even(n: number) {
  const r = Math.round(n);
  return r % 2 === 0 ? r : r + 1;
}

/** Output size for an aspect at a given long-edge resolution. */
export function outputSize(aspect: string, srcW: number, srcH: number, longEdge: number) {
  if (aspect === "source" || !ASPECTS[aspect]) {
    const s = longEdge / Math.max(srcW, srcH);
    return { width: even(srcW * Math.min(1, s)), height: even(srcH * Math.min(1, s)) };
  }
  const a = ASPECTS[aspect];
  const s = longEdge / Math.max(a.w, a.h);
  return { width: even(a.w * s), height: even(a.h * s) };
}
