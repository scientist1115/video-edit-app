// Browser-side rendering helpers for captions: converts the shared layout to
// inline styles and the CSS animation timing (negative animation-delay +
// paused) so the overlay always shows exactly the frame at the playhead.
import type { Caption } from "../types";
import type { CaptionLayout, StyledRun } from "../captionLayout";
import { splitColor } from "../captionLayout";
import { motionTiming, ANIM_BY_ID } from "../animations";
import { faceRatio } from "./fontMetrics";

export function ringShadow(radius: number, color: string, dx = 0, dy = 0, steps = 16): string[] {
  if (radius <= 0) return [`${dx}px ${dy}px 0 ${color}`];
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push(`${(dx + Math.cos(a) * radius).toFixed(2)}px ${(dy + Math.sin(a) * radius).toFixed(2)}px 0 ${color}`);
  }
  // fill the inside of the ring for thick outlines
  if (radius > 3) out.push(...ringShadow(radius / 2, color, dx, dy, 10));
  return out;
}

export function cssColor(hex: string, alphaMul = 1) {
  const { rgb, alpha } = splitColor(hex);
  const r = parseInt(rgb.slice(1, 3), 16), g = parseInt(rgb.slice(3, 5), 16), b = parseInt(rgb.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${(alpha * alphaMul).toFixed(3)})`;
}

export function runStyle(run: StyledRun, layout: CaptionLayout): React.CSSProperties {
  const p = layout.preset;
  const st: React.CSSProperties = {
    fontFamily: `"${run.font}"`,
    fontWeight: run.weight,
    fontStyle: run.italic ? "italic" : "normal",
    fontSize: `${run.sizePx}px`,
    color: cssColor(run.color),
    letterSpacing: `${p.letterSpacing}em`,
    textDecoration: run.underline ? "underline" : undefined,
    lineHeight: `${faceRatio(run.font, run.weight)}`,
  };
  const shadows: string[] = [];
  if (p.mode !== "box") {
    const s = layout.scale;
    if (run.highlight) {
      // highlighter = thick outline in the highlight colour (same as libass \bord)
      const w = Math.max(p.outline?.width ?? 0, 7) * s * 1.6;
      shadows.push(...ringShadow(w, `color-mix(in srgb, ${cssColor(run.highlight)} calc(var(--mark, 1) * 100%), transparent)`));
    } else if (p.outline && p.outline.width > 0) shadows.push(...ringShadow(p.outline.width * s, cssColor(p.outline.color)));
    if (p.shadow && (p.shadow.x || p.shadow.y)) {
      const w = run.highlight ? Math.max(p.outline?.width ?? 0, 7) * s * 1.6 : (p.outline?.width ?? 0) * s;
      shadows.push(...ringShadow(w, cssColor(p.shadow.color), p.shadow.x * s, p.shadow.y * s));
    }
  }
  if (shadows.length) st.textShadow = shadows.join(",");
  return st;
}

export function boxStyle(layout: CaptionLayout): React.CSSProperties | undefined {
  const p = layout.preset;
  if (p.mode !== "box" || !p.bg) return undefined;
  const pad = p.boxPad * layout.scale;
  const st: React.CSSProperties = { background: cssColor(p.bg), padding: `${pad}px`, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" };
  if (p.shadow && (p.shadow.x || p.shadow.y)) st.boxShadow = `${p.shadow.x * layout.scale}px ${p.shadow.y * layout.scale}px 0 ${cssColor(p.shadow.color)}`;
  return st;
}

/** Animation style strings for the three nested block wrappers at local time t. */
export function blockAnimations(cap: Caption, t: number, override?: Partial<Caption["animation"]>) {
  const cfg = { ...cap.animation, ...(override ?? {}) };
  const total = cap.end - cap.start;
  const tm = motionTiming(cfg, total);
  const mk = (id: string, start: number, dur: number, infinite = false): React.CSSProperties | undefined =>
    ANIM_BY_ID.has(id)
      ? { animationName: `acs-${id}`, animationDuration: `${dur}s`, animationTimingFunction: "linear", animationFillMode: "both", animationPlayState: "paused", animationDelay: `${(start - t).toFixed(4)}s`, animationIterationCount: infinite ? "infinite" : 1 }
      : undefined;
  return {
    cfg,
    tm,
    in: mk(cfg.in, 0, tm.d),
    out: mk(cfg.out, tm.outStart, tm.d),
    emphasis: mk(cfg.emphasis, tm.emphasisStart, tm.emphasisPeriod, cfg.loop),
  };
}

export function charAnimation(cfg: Caption["animation"], tm: ReturnType<typeof motionTiming>, t: number, index: number): React.CSSProperties | undefined {
  if (!ANIM_BY_ID.has(cfg.char)) return undefined;
  const start = tm.charStart + index * tm.charStep;
  const loop = cfg.loop && cfg.char === "wave";
  return { display: "inline-block", transformOrigin: "50% 100%", animationName: `acs-${cfg.char}`, animationDuration: `${tm.charDur}s`, animationTimingFunction: "linear", animationFillMode: "both", animationPlayState: "paused", animationDelay: `${(start - t).toFixed(4)}s`, animationIterationCount: loop ? "infinite" : 1, whiteSpace: "pre" };
}
