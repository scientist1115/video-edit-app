// Web Audio sound-effect synthesizer. Each effect is generated from code (no
// downloads). Randomness uses a fixed seed so the live preview and the offline
// render uploaded for export are bit-for-bit the same recipe.
import { SFX_BY_ID } from "../sfxCatalog";

type Recipe = (ctx: BaseAudioContext, out: AudioNode, t: number) => void;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext) {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    const r = rng(42);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

function env(ctx: BaseAudioContext, t: number, a: number, peak: number, d: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  return g;
}

function tone(ctx: BaseAudioContext, out: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, dur: number, peak: number, attack = 0.005) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = env(ctx, t, attack, peak, dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
  return o;
}

function burst(ctx: BaseAudioContext, out: AudioNode, t: number, dur: number, peak: number, filter: BiquadFilterType, f0: number, f1 = f0, q = 1, offset = 0) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const bq = ctx.createBiquadFilter();
  bq.type = filter;
  bq.Q.value = q;
  bq.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) bq.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = env(ctx, t, Math.min(0.02, dur / 4), peak, dur);
  s.connect(bq).connect(g).connect(out);
  s.start(t, offset);
  s.stop(t + dur + 0.05);
}

const RECIPES: Record<string, Recipe> = {
  thud: (c, o, t) => {
    tone(c, o, t, "sine", 140, 38, 0.55, 0.95, 0.002);
    burst(c, o, t, 0.12, 0.5, "lowpass", 900, 200);
  },
  ding: (c, o, t) => {
    tone(c, o, t, "sine", 1568, 1568, 0.9, 0.35);
    tone(c, o, t, "sine", 3136, 3136, 0.4, 0.08);
    tone(c, o, t + 0.13, "sine", 2093, 2093, 0.95, 0.4);
    tone(c, o, t + 0.13, "sine", 4186, 4186, 0.45, 0.08);
  },
  pop: (c, o, t) => {
    tone(c, o, t, "sine", 380, 1500, 0.13, 0.7, 0.003);
    tone(c, o, t, "triangle", 760, 2400, 0.08, 0.15, 0.003);
  },
  dudung: (c, o, t) => {
    for (const [dt, f] of [[0, 62], [0.32, 52]] as const) {
      tone(c, o, t + dt, "sine", f * 1.6, f, 0.6, 0.9, 0.003);
      tone(c, o, t + dt, "sawtooth", f, f * 0.9, 0.35, 0.18, 0.003);
      burst(c, o, t + dt, 0.1, 0.35, "lowpass", 600, 150);
    }
  },
  beep: (c, o, t) => {
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 1000;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.4, t + 0.01);
    g.gain.setValueAtTime(0.4, t + 0.8);
    g.gain.linearRampToValueAtTime(0, t + 0.85);
    osc.connect(g).connect(o);
    osc.start(t);
    osc.stop(t + 0.9);
  },
  boing: (c, o, t) => {
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.08);
    osc.frequency.exponentialRampToValueAtTime(260, t + 0.7);
    const lfo = c.createOscillator();
    lfo.frequency.setValueAtTime(18, t);
    lfo.frequency.linearRampToValueAtTime(6, t + 0.7);
    const lg = c.createGain();
    lg.gain.setValueAtTime(90, t);
    lg.gain.exponentialRampToValueAtTime(5, t + 0.7);
    lfo.connect(lg).connect(osc.frequency);
    const g = env(c, t, 0.005, 0.6, 0.72);
    osc.connect(g).connect(o);
    osc.start(t); lfo.start(t);
    osc.stop(t + 0.8); lfo.stop(t + 0.8);
  },
  swoosh: (c, o, t) => burst(c, o, t, 0.42, 0.7, "bandpass", 700, 4200, 1.4),
  click: (c, o, t) => {
    burst(c, o, t, 0.025, 0.9, "highpass", 2500);
    burst(c, o, t + 0.07, 0.04, 0.7, "bandpass", 1800, 1800, 2, 0.5);
  },
  typing: (c, o, t) => {
    const r = rng(7);
    let dt = 0;
    while (dt < 0.95) {
      burst(c, o, t + dt, 0.03, 0.35 + r() * 0.35, "bandpass", 2200 + r() * 1800, 2200, 3, r());
      dt += 0.06 + r() * 0.07;
    }
  },
  whoom: (c, o, t) => {
    const osc = c.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(70, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.85);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(200, t);
    lp.frequency.exponentialRampToValueAtTime(2500, t + 0.85);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    osc.connect(lp).connect(g).connect(o);
    osc.start(t);
    osc.stop(t + 0.95);
    burst(c, o, t, 0.85, 0.15, "bandpass", 300, 1800, 1);
  },
};

let liveCtx: AudioContext | null = null;
export function audioCtx() {
  if (!liveCtx) liveCtx = new AudioContext();
  if (liveCtx.state === "suspended") void liveCtx.resume();
  return liveCtx;
}

/** Play an effect now (or at ctx time `when`), returns a stop function. */
export function playSfx(id: string, volume = 0.8, when?: number, offset = 0) {
  const r = RECIPES[id];
  if (!r) return () => {};
  const ctx = audioCtx();
  const g = ctx.createGain();
  g.gain.value = volume;
  g.connect(ctx.destination);
  const start = (when ?? ctx.currentTime) - offset;
  r(ctx, g, Math.max(ctx.currentTime, start));
  return () => { try { g.disconnect(); } catch { /* already gone */ } };
}

export async function renderSfxWav(id: string): Promise<Blob> {
  const def = SFX_BY_ID.get(id);
  const r = RECIPES[id];
  if (!def || !r) throw new Error(`unknown sfx ${id}`);
  const sr = 48000;
  const len = Math.ceil((def.duration + 0.2) * sr);
  const ctx = new OfflineAudioContext(2, len, sr);
  r(ctx, ctx.destination, 0);
  const buf = await ctx.startRendering();
  return wav(buf);
}

function wav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); data.setUint32(4, 36 + len * ch * 2, true); w(8, "WAVE"); w(12, "fmt ");
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true); data.setUint32(24, sr, true);
  data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); w(36, "data"); data.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, chans[c][i])); data.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([data.buffer], { type: "audio/wav" });
}
