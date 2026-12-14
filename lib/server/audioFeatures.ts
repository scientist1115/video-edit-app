import { ffmpegToBuffer } from "./ffmpeg";

/** Decode audio to mono float PCM at `rate` Hz. */
export async function decodePcm(file: string, rate: number, signal?: AbortSignal, maxSeconds?: number): Promise<Float32Array> {
  const args = ["-i", file, "-vn", "-ac", "1", "-ar", String(rate)];
  if (maxSeconds) args.push("-t", String(maxSeconds));
  args.push("-f", "f32le", "pipe:1");
  const buf = await ffmpegToBuffer(args, signal);
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
}

export function rmsWindows(pcm: Float32Array, rate: number, win: number): number[] {
  const n = Math.max(1, Math.round(rate * win));
  const out: number[] = [];
  for (let i = 0; i < pcm.length; i += n) {
    let s = 0;
    const end = Math.min(pcm.length, i + n);
    for (let j = i; j < end; j++) s += pcm[j] * pcm[j];
    const rms = Math.sqrt(s / Math.max(1, end - i));
    out.push(rms > 0 ? Math.max(-90, 20 * Math.log10(rms)) : -90);
  }
  return out;
}

export function peaksForWaveform(pcm: Float32Array, rate: number, win = 0.05): number[] {
  const n = Math.max(1, Math.round(rate * win));
  const out: number[] = [];
  for (let i = 0; i < pcm.length; i += n) {
    let m = 0;
    const end = Math.min(pcm.length, i + n);
    for (let j = i; j < end; j++) m = Math.max(m, Math.abs(pcm[j]));
    out.push(Math.round(Math.min(1, m) * 100) / 100);
  }
  return out;
}

export function silencesFrom(energy: number[], win: number, threshold = -42, minDur = 0.8) {
  const out: { start: number; end: number }[] = [];
  let s = -1;
  energy.forEach((e, i) => {
    if (e < threshold) { if (s < 0) s = i; }
    else if (s >= 0) { if ((i - s) * win >= minDur) out.push({ start: s * win, end: i * win }); s = -1; }
  });
  if (s >= 0 && (energy.length - s) * win >= minDur) out.push({ start: s * win, end: energy.length * win });
  return out;
}

export function peaksFrom(energy: number[], win: number, max = 12) {
  if (!energy.length) return [];
  const mean = energy.reduce((a, b) => a + b, 0) / energy.length;
  const sd = Math.sqrt(energy.reduce((a, b) => a + (b - mean) ** 2, 0) / energy.length);
  const cand: { t: number; v: number }[] = [];
  for (let i = 1; i < energy.length - 1; i++) {
    if (energy[i] > mean + sd * 1.2 && energy[i] >= energy[i - 1] && energy[i] >= energy[i + 1]) cand.push({ t: i * win, v: energy[i] });
  }
  const picked: { t: number; v: number }[] = [];
  for (const c of cand.sort((a, b) => b.v - a.v)) {
    if (picked.every((p) => Math.abs(p.t - c.t) > 2)) picked.push(c);
    if (picked.length >= max) break;
  }
  return picked.map((p) => Math.round(p.t * 10) / 10).sort((a, b) => a - b);
}

/** Rough tempo via onset-envelope autocorrelation (60–180 BPM). */
export function estimateTempo(pcm: Float32Array, rate: number): number | undefined {
  const hop = Math.round(rate * 0.01);
  const env: number[] = [];
  let prev = 0;
  for (let i = 0; i + hop < pcm.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += Math.abs(pcm[j]);
    const v = s / hop;
    env.push(Math.max(0, v - prev));
    prev = v;
  }
  if (env.length < 400) return undefined;
  let best = 0, bestLag = 0;
  for (let bpm = 60; bpm <= 180; bpm++) {
    const lag = Math.round(6000 / bpm);
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    if (s > best) { best = s; bestLag = lag; }
  }
  return bestLag ? Math.round(6000 / bestLag) : undefined;
}
