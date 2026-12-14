import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import type { MediaMeta } from "../types";

// Binary resolution order: FFMPEG_PATH env → system ffmpeg (Homebrew/apt) →
// ffmpeg-static npm package. System builds are preferred because they reliably
// include libass (caption rendering).
const require_ = createRequire(import.meta.url);

function which(cmd: string): string | null {
  const candidates = [`/opt/homebrew/bin/${cmd}`, `/usr/local/bin/${cmd}`, `/usr/bin/${cmd}`];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [cmd], { encoding: "utf8" });
  const p = r.stdout?.split(/\r?\n/)[0]?.trim();
  return p && fs.existsSync(p) ? p : null;
}

let resolved: { ffmpeg: string; ffprobe: string } | null = null;
export function bins() {
  if (resolved) return resolved;
  let ffmpeg = process.env.FFMPEG_PATH || which("ffmpeg");
  let ffprobe = process.env.FFPROBE_PATH || which("ffprobe");
  if (!ffmpeg) {
    try { ffmpeg = require_("ffmpeg-static") as string; } catch { /* not installed */ }
  }
  if (!ffprobe) {
    try { ffprobe = (require_("ffprobe-static") as { path: string }).path; } catch { /* not installed */ }
  }
  resolved = { ffmpeg: ffmpeg || "ffmpeg", ffprobe: ffprobe || "ffprobe" };
  return resolved;
}

let caps: { ok: boolean; version: string; libass: boolean; xfade: boolean; error?: string } | null = null;
export function ffmpegCapabilities() {
  if (caps) return caps;
  try {
    const v = spawnSync(bins().ffmpeg, ["-hide_banner", "-version"], { encoding: "utf8" });
    if (v.status !== 0) throw new Error(v.stderr || "ffmpeg not runnable");
    const f = spawnSync(bins().ffmpeg, ["-hide_banner", "-filters"], { encoding: "utf8" });
    caps = {
      ok: true,
      version: v.stdout.split("\n")[0],
      libass: / ass +V->V/.test(f.stdout),
      xfade: / xfade +VV->V/.test(f.stdout),
    };
  } catch (e) {
    caps = { ok: false, version: "", libass: false, xfade: false, error: String((e as Error).message) };
  }
  return caps;
}

export interface RunOptions {
  signal?: AbortSignal;
  duration?: number; // expected output duration for progress
  onProgress?: (p: number) => void;
  onLine?: (line: string) => void; // stderr lines
}

/** Runs ffmpeg; resolves with stderr text. Kills the process on abort. */
export function runFfmpeg(args: string[], opts: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new Error("canceled"));
    const full = ["-hide_banner", "-nostdin", "-y", "-progress", "pipe:1", "-nostats", ...args];
    const proc = spawn(bins().ffmpeg, full, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let buf = "";
    const onAbort = () => proc.kill("SIGKILL");
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    proc.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const m = line.match(/^out_time_us=(\d+)/);
        if (m && opts.duration && opts.onProgress) opts.onProgress(Math.min(1, Number(m[1]) / 1e6 / opts.duration));
      }
    });
    let errBuf = "";
    proc.stderr.on("data", (d: Buffer) => {
      const s = d.toString();
      stderr += s;
      if (stderr.length > 2_000_000) stderr = stderr.slice(-1_000_000);
      if (opts.onLine) {
        errBuf += s;
        let i;
        while ((i = errBuf.indexOf("\n")) >= 0) {
          opts.onLine(errBuf.slice(0, i));
          errBuf = errBuf.slice(i + 1);
        }
      }
    });
    proc.on("error", (e) => reject(e));
    proc.on("close", (code) => {
      opts.signal?.removeEventListener("abort", onAbort);
      if (opts.signal?.aborted) return reject(new Error("canceled"));
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg exited with ${code}: ${stderr.split("\n").filter(Boolean).slice(-6).join(" | ")}`));
    });
  });
}

/** Raw PCM / bytes from ffmpeg stdout (used for waveform & music features). */
export function ffmpegToBuffer(args: string[], signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bins().ffmpeg, ["-hide_banner", "-nostdin", "-loglevel", "error", ...args], { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let err = "";
    const onAbort = () => proc.kill("SIGKILL");
    signal?.addEventListener("abort", onAbort, { once: true });
    proc.stdout.on("data", (d: Buffer) => chunks.push(d));
    proc.stderr.on("data", (d: Buffer) => (err += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) return reject(new Error("canceled"));
      if (code === 0) resolve(Buffer.concat(chunks)); else reject(new Error(err || `ffmpeg exited ${code}`));
    });
  });
}

interface ProbeStream { codec_type: string; codec_name?: string; width?: number; height?: number; r_frame_rate?: string; avg_frame_rate?: string; duration?: string; tags?: Record<string, string>; side_data_list?: { rotation?: number }[] }

export function probe(file: string): Promise<MediaMeta> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bins().ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (err += d));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0) return reject(new Error(err || "ffprobe failed"));
      try {
        const j = JSON.parse(out) as { streams: ProbeStream[]; format: { duration?: string; bit_rate?: string; format_name?: string } };
        const v = j.streams.find((s) => s.codec_type === "video" && s.codec_name !== "mjpeg" && s.codec_name !== "png");
        const a = j.streams.find((s) => s.codec_type === "audio");
        const rate = (r?: string) => {
          if (!r) return undefined;
          const [n, d] = r.split("/").map(Number);
          return d ? Math.round((n / d) * 100) / 100 : n;
        };
        let rotation = Number(v?.tags?.rotate ?? v?.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? 0) || 0;
        rotation = ((rotation % 360) + 360) % 360;
        const swap = rotation === 90 || rotation === 270;
        resolve({
          duration: Number(j.format.duration ?? v?.duration ?? a?.duration ?? 0),
          width: v ? (swap ? v.height : v.width) : undefined,
          height: v ? (swap ? v.width : v.height) : undefined,
          fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate),
          videoCodec: v?.codec_name,
          audioCodec: a?.codec_name,
          hasAudio: !!a,
          hasVideo: !!v,
          bitrate: j.format.bit_rate ? Number(j.format.bit_rate) : undefined,
          rotation,
          format: j.format.format_name,
        });
      } catch (e) {
        reject(e);
      }
    });
  });
}
