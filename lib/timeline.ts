import type { Timeline, VideoClip, Caption, AudioClip, OutputSettings } from "./types";

export interface ClipPlacement {
  clip: VideoClip;
  index: number;
  start: number; // timeline start (includes overlap from the incoming transition)
  end: number;
  duration: number;
  transIn: number; // seconds of overlap with the previous clip
}

export function clipDuration(c: VideoClip) {
  return Math.max(0.04, c.out - c.in);
}

/** Effective transition length — never longer than half of either neighbour. */
export function transitionLength(prev: VideoClip | undefined, c: VideoClip) {
  if (!prev || !c.transition || c.transition.type === "cut") return 0;
  return Math.max(0, Math.min(c.transition.duration, clipDuration(prev) / 2, clipDuration(c) / 2));
}

export function layoutVideo(video: VideoClip[]): ClipPlacement[] {
  const out: ClipPlacement[] = [];
  let t = 0;
  video.forEach((clip, index) => {
    const d = clipDuration(clip);
    const tr = transitionLength(video[index - 1], clip);
    const start = Math.max(0, t - tr);
    out.push({ clip, index, start, end: start + d, duration: d, transIn: tr });
    t = start + d;
  });
  return out;
}

export function timelineDuration(tl: Timeline): number {
  const v = layoutVideo(tl.video);
  const videoEnd = v.length ? v[v.length - 1].end : 0;
  if (videoEnd > 0) return videoEnd;
  const ends = [...tl.captions, ...tl.music, ...tl.sfx].map((c) => c.end);
  return ends.length ? Math.max(...ends) : 0;
}

/** The clip that should be visible at time t (the later clip wins during transitions). */
export function clipAt(layout: ClipPlacement[], t: number): ClipPlacement | undefined {
  for (let i = layout.length - 1; i >= 0; i--) {
    if (t >= layout[i].start && t < layout[i].end) return layout[i];
  }
  return layout.length && t >= layout[layout.length - 1].end ? undefined : layout[0];
}

export function captionsAt(caps: Caption[], t: number) {
  return caps.filter((c) => t >= c.start && t < c.end);
}

export function audioAt(clips: AudioClip[], t: number) {
  return clips.filter((c) => t >= c.start && t < c.end);
}

export function emptyTimeline(): Timeline {
  return { video: [], captions: [], music: [], sfx: [] };
}

export function defaultOutput(): OutputSettings {
  return { aspect: "9:16", width: 1080, height: 1920, fps: 30, quality: "standard", autoSfx: true, loudnorm: true };
}

/** Stable short hash used for render caching and "what changed" checks. */
export function hashString(s: string): string {
  let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(",")}}`;
}

export function fmtTime(sec: number, withFrac = true): string {
  if (!Number.isFinite(sec)) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return withFrac ? `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}` : `${String(m).padStart(2, "0")}:${String(Math.floor(s)).padStart(2, "0")}`;
}
