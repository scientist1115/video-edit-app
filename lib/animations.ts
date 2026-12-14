// Caption motion engine.
//
// Every animation is defined ONCE as keyframes of a small set of properties
// (opacity, x/y in em, scale, scaleY, rotate, blur). From that definition we
//  - compile CSS @keyframes (preview, driven by animation-delay), and
//  - sample the same curve frame-by-frame for the ASS/libass renderer.
// Both sides read the same SAMPLES table, so timing and shape match.
//
// Per-character animations are restricted to opacity / scaleY / mark so that
// libass (which cannot move single glyphs) can reproduce them exactly.

export type AnimGroup = "in" | "out" | "emphasis" | "char";

export interface AnimState {
  opacity: number;
  x: number; // em
  y: number; // em
  scale: number;
  scaleY: number;
  rotate: number; // deg, clockwise
  blur: number; // em
  mark: number; // 0..1 highlighter progress (char group)
}

export interface AnimKey extends Partial<AnimState> {
  t: number; // 0..1
}

export type Ease = "linear" | "out" | "in" | "inout" | "back" | "elastic" | "bounce";

export interface AnimDef {
  id: string;
  name: string;
  group: AnimGroup;
  ease: Ease;
  keys: AnimKey[];
  sfx?: string; // Auto-SFX pairing
  charStep?: number; // seconds between characters for char group
}

export const IDENTITY: AnimState = { opacity: 1, x: 0, y: 0, scale: 1, scaleY: 1, rotate: 0, blur: 0, mark: 1 };

export const ANIMATIONS: AnimDef[] = [
  // entrance
  { id: "fade-in", name: "Fade In", group: "in", ease: "out", keys: [{ t: 0, opacity: 0 }, { t: 1, opacity: 1 }] },
  { id: "slide-up-in", name: "Slide Up", group: "in", ease: "out", sfx: "swoosh", keys: [{ t: 0, opacity: 0, y: 0.9 }, { t: 1, opacity: 1, y: 0 }] },
  { id: "slide-down-in", name: "Slide Down", group: "in", ease: "out", sfx: "swoosh", keys: [{ t: 0, opacity: 0, y: -0.9 }, { t: 1, opacity: 1, y: 0 }] },
  { id: "pop-in", name: "Pop-in Bounce", group: "in", ease: "linear", sfx: "pop", keys: [{ t: 0, opacity: 0, scale: 0.3 }, { t: 0.55, opacity: 1, scale: 1.18 }, { t: 0.78, scale: 0.94 }, { t: 1, scale: 1 }] },
  { id: "zoom-in", name: "Zoom In", group: "in", ease: "out", sfx: "whoom", keys: [{ t: 0, opacity: 0, scale: 1.9 }, { t: 1, opacity: 1, scale: 1 }] },
  { id: "blur-in", name: "Blur Reveal", group: "in", ease: "out", keys: [{ t: 0, opacity: 0, blur: 0.35 }, { t: 1, opacity: 1, blur: 0 }] },
  { id: "elastic-in", name: "Elastic", group: "in", ease: "elastic", sfx: "boing", keys: [{ t: 0, scale: 0, opacity: 0 }, { t: 0.15, opacity: 1 }, { t: 1, scale: 1 }] },
  // exit
  { id: "fade-out", name: "Fade Out", group: "out", ease: "in", keys: [{ t: 0, opacity: 1 }, { t: 1, opacity: 0 }] },
  { id: "slide-up-out", name: "Slide Up Out", group: "out", ease: "in", keys: [{ t: 0, y: 0, opacity: 1 }, { t: 1, y: -0.9, opacity: 0 }] },
  { id: "slide-down-out", name: "Slide Down Out", group: "out", ease: "in", keys: [{ t: 0, y: 0, opacity: 1 }, { t: 1, y: 0.9, opacity: 0 }] },
  { id: "zoom-out", name: "Zoom Out", group: "out", ease: "in", keys: [{ t: 0, scale: 1, opacity: 1 }, { t: 1, scale: 0.4, opacity: 0 }] },
  { id: "blur-out", name: "Blur Out", group: "out", ease: "in", keys: [{ t: 0, blur: 0, opacity: 1 }, { t: 1, blur: 0.35, opacity: 0 }] },
  { id: "pop-out", name: "Pop Out", group: "out", ease: "linear", keys: [{ t: 0, scale: 1 }, { t: 0.35, scale: 1.15, opacity: 1 }, { t: 1, scale: 0, opacity: 0 }] },
  // emphasis (variety)
  { id: "shake", name: "Shake", group: "emphasis", ease: "linear", sfx: "thud", keys: [{ t: 0, x: 0, rotate: 0 }, { t: 0.1, x: -0.12, rotate: -3 }, { t: 0.2, x: 0.12, rotate: 3 }, { t: 0.3, x: -0.1, rotate: -2 }, { t: 0.4, x: 0.1, rotate: 2 }, { t: 0.5, x: -0.06, rotate: -1 }, { t: 0.6, x: 0.06, rotate: 1 }, { t: 0.75, x: 0, rotate: 0 }, { t: 1, x: 0, rotate: 0 }] },
  { id: "pulse", name: "Pulse", group: "emphasis", ease: "inout", keys: [{ t: 0, scale: 1 }, { t: 0.5, scale: 1.12 }, { t: 1, scale: 1 }] },
  { id: "elastic", name: "Elastic Stretch", group: "emphasis", ease: "linear", sfx: "boing", keys: [{ t: 0, scale: 1, scaleY: 1 }, { t: 0.2, scaleY: 0.7, scale: 1.12 }, { t: 0.4, scaleY: 1.15, scale: 0.95 }, { t: 0.6, scaleY: 0.93, scale: 1.03 }, { t: 0.8, scaleY: 1.03, scale: 1 }, { t: 1, scaleY: 1, scale: 1 }] },
  { id: "wobble", name: "Wobble", group: "emphasis", ease: "inout", keys: [{ t: 0, rotate: 0 }, { t: 0.25, rotate: -6 }, { t: 0.75, rotate: 6 }, { t: 1, rotate: 0 }] },
  { id: "float", name: "Float", group: "emphasis", ease: "inout", keys: [{ t: 0, y: 0 }, { t: 0.5, y: -0.15 }, { t: 1, y: 0 }] },
  // per character
  { id: "typewriter", name: "Typewriter", group: "char", ease: "linear", sfx: "typing", charStep: 0.06, keys: [{ t: 0, opacity: 0 }, { t: 0.01, opacity: 1 }, { t: 1, opacity: 1 }] },
  { id: "wave", name: "Wave", group: "char", ease: "inout", charStep: 0.05, keys: [{ t: 0, scaleY: 1 }, { t: 0.5, scaleY: 1.35 }, { t: 1, scaleY: 1 }] },
  { id: "stagger", name: "Stagger", group: "char", ease: "out", sfx: "pop", charStep: 0.045, keys: [{ t: 0, opacity: 0, scaleY: 0.2 }, { t: 1, opacity: 1, scaleY: 1 }] },
  { id: "highlighter", name: "형광펜 밑줄", group: "char", ease: "linear", sfx: "ding", charStep: 0.035, keys: [{ t: 0, mark: 0 }, { t: 1, mark: 1 }] },
];

export const ANIM_BY_ID = new Map(ANIMATIONS.map((a) => [a.id, a]));

export function animsByGroup(g: AnimGroup) {
  return ANIMATIONS.filter((a) => a.group === g);
}

function ease(kind: Ease, p: number): number {
  p = Math.min(1, Math.max(0, p));
  switch (kind) {
    case "out": return 1 - (1 - p) * (1 - p) * (1 - p);
    case "in": return p * p * p;
    case "inout": return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    case "back": { const c = 1.70158; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); }
    case "elastic": return p === 0 || p === 1 ? p : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    case "bounce": { const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375; return n * (p -= 2.625 / d) * p + 0.984375; }
    default: return p;
  }
}

const PROPS: (keyof AnimState)[] = ["opacity", "x", "y", "scale", "scaleY", "rotate", "blur", "mark"];

/** Exact evaluation of a definition at progress p (0..1). */
function evaluate(def: AnimDef, p: number): AnimState {
  const out: AnimState = { ...IDENTITY };
  // the global easing is applied to time for whole-curve eases (elastic/bounce/back),
  // and per segment for the simple eases.
  const global = def.ease === "elastic" || def.ease === "bounce" || def.ease === "back";
  for (const prop of PROPS) {
    const keys = def.keys.filter((k) => k[prop] !== undefined);
    if (!keys.length) continue;
    if (global) {
      const a = keys[0][prop] as number, b = keys[keys.length - 1][prop] as number;
      const t0 = keys[0].t, t1 = keys[keys.length - 1].t;
      if (keys.length === 2 || prop === "scale") {
        const lp = t1 > t0 ? (p - t0) / (t1 - t0) : 1;
        out[prop] = p <= t0 ? a : p >= t1 ? b : a + (b - a) * ease(def.ease, lp);
        continue;
      }
    }
    if (p <= keys[0].t) { out[prop] = keys[0][prop] as number; continue; }
    if (p >= keys[keys.length - 1].t) { out[prop] = keys[keys.length - 1][prop] as number; continue; }
    for (let i = 0; i < keys.length - 1; i++) {
      const k0 = keys[i], k1 = keys[i + 1];
      if (p >= k0.t && p <= k1.t) {
        const lp = k1.t > k0.t ? (p - k0.t) / (k1.t - k0.t) : 1;
        const e = global ? lp : ease(def.ease, lp);
        out[prop] = (k0[prop] as number) + ((k1[prop] as number) - (k0[prop] as number)) * e;
        break;
      }
    }
  }
  return out;
}

export const SAMPLE_COUNT = 40;
const sampleCache = new Map<string, AnimState[]>();

/** Canonical sample table shared by CSS and ASS. */
export function samples(def: AnimDef): AnimState[] {
  let s = sampleCache.get(def.id);
  if (!s) {
    s = Array.from({ length: SAMPLE_COUNT + 1 }, (_, i) => evaluate(def, i / SAMPLE_COUNT));
    sampleCache.set(def.id, s);
  }
  return s;
}

/** Linear interpolation inside the sample table — what both renderers see. */
export function sampleAt(def: AnimDef, p: number): AnimState {
  const s = samples(def);
  const x = Math.min(1, Math.max(0, p)) * SAMPLE_COUNT;
  const i = Math.min(SAMPLE_COUNT - 1, Math.floor(x));
  const f = x - i;
  const a = s[i], b = s[i + 1];
  const o = { ...IDENTITY };
  for (const k of PROPS) o[k] = a[k] + (b[k] - a[k]) * f;
  return o;
}

export function combine(a: AnimState, b: AnimState): AnimState {
  return {
    opacity: a.opacity * b.opacity,
    x: a.x + b.x,
    y: a.y + b.y,
    scale: a.scale * b.scale,
    scaleY: a.scaleY * b.scaleY,
    rotate: a.rotate + b.rotate,
    blur: a.blur + b.blur,
    mark: Math.min(a.mark, b.mark),
  };
}

export interface MotionConfig {
  in: string;
  out: string;
  emphasis: string;
  char: string;
  duration: number;
  loop: boolean;
}

/** Block-level (whole line) motion at time t seconds after caption start. */
export function blockState(cfg: MotionConfig, t: number, total: number): AnimState {
  const d = clampDur(cfg.duration, total);
  let st = { ...IDENTITY };
  const inDef = ANIM_BY_ID.get(cfg.in);
  const outDef = ANIM_BY_ID.get(cfg.out);
  const emDef = ANIM_BY_ID.get(cfg.emphasis);
  if (inDef) st = combine(st, sampleAt(inDef, t / d));
  if (outDef) st = combine(st, sampleAt(outDef, (t - (total - d)) / d));
  if (emDef) {
    const start = inDef ? d : 0;
    const local = t - start;
    if (local >= 0) {
      const period = Math.max(0.2, d * 1.6);
      const p = cfg.loop ? (local % period) / period : local / period;
      st = combine(st, sampleAt(emDef, p));
    }
  }
  return st;
}

/** Timing values the CSS preview needs to mirror blockState/charState. */
export function motionTiming(cfg: MotionConfig, total: number) {
  const d = clampDur(cfg.duration, total);
  const hasIn = ANIM_BY_ID.has(cfg.in);
  const charDef = ANIM_BY_ID.get(cfg.char);
  return {
    d,
    emphasisStart: hasIn ? d : 0,
    emphasisPeriod: Math.max(0.2, d * 1.6),
    outStart: total - d,
    charStart: hasIn ? d * 0.5 : 0,
    charStep: charDef?.charStep ?? 0.05,
    charDur: charDef?.id === "typewriter" ? Math.max(0.05, charDef.charStep ?? 0.05) : d,
  };
}

export function charStep(cfg: MotionConfig) {
  const def = ANIM_BY_ID.get(cfg.char);
  return def?.charStep ?? 0.05;
}

/** Per-character motion: index across the whole caption. */
export function charState(cfg: MotionConfig, t: number, index: number, total: number): AnimState {
  const def = ANIM_BY_ID.get(cfg.char);
  if (!def) return { ...IDENTITY };
  const d = clampDur(cfg.duration, total);
  const start = (ANIM_BY_ID.get(cfg.in) ? d * 0.5 : 0) + index * (def.charStep ?? 0.05);
  const cd = def.id === "typewriter" ? Math.max(0.05, def.charStep ?? 0.05) : d;
  let p = (t - start) / cd;
  if (cfg.loop && def.group === "char" && def.id === "wave" && p > 1) p = p % 1;
  return sampleAt(def, p);
}

export function clampDur(d: number, total: number) {
  return Math.max(0.2, Math.min(1.5, d, total / 2.05));
}

// ---------- CSS compilation ----------

function stateToCss(s: AnimState, flipOrigin = false): string {
  void flipOrigin;
  const parts = [`opacity:${s.opacity.toFixed(3)}`];
  parts.push(
    `transform:translate(${s.x.toFixed(3)}em,${s.y.toFixed(3)}em) rotate(${s.rotate.toFixed(2)}deg) scale(${s.scale.toFixed(3)},${(s.scale * s.scaleY).toFixed(3)})`,
  );
  parts.push(`filter:blur(${s.blur.toFixed(3)}em)`);
  return parts.join(";");
}

/** @keyframes for every animation, built from the shared sample table. */
export function keyframesCss(): string {
  return ANIMATIONS.map((def) => {
    const s = samples(def);
    const frames = s
      .map((st, i) => {
        const pct = ((i / SAMPLE_COUNT) * 100).toFixed(2);
        if (def.group === "char") {
          return `${pct}%{opacity:${st.opacity.toFixed(3)};transform:scaleY(${st.scaleY.toFixed(3)});--mark:${st.mark.toFixed(3)}}`;
        }
        return `${pct}%{${stateToCss(st)}}`;
      })
      .join("");
    return `@keyframes acs-${def.id}{${frames}}`;
  }).join("\n");
}
