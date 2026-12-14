// Final render (background job). Uses ORIGINAL media, never proxies.
// Incremental: each clip is normalised into a cached segment keyed by a hash of
// everything that affects its pixels/audio, so re-rendering after a small edit
// only re-encodes the clips that actually changed.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Project, RenderRecord, VideoClip, AudioClip, MediaAsset } from "../types";
import type { JobContext } from "./queue";
import { runFfmpeg, ffmpegCapabilities } from "./ffmpeg";
import { abs, rel, ensureDir, projectDir, updateProject, readJson, writeJsonAtomic } from "./storage";
import { layoutVideo, timelineDuration, hashString, stableStringify } from "../timeline";
import { computeFraming, even } from "../framing";
import { gradeToFfmpeg } from "../color";
import { buildAss } from "./ass";
import { fontsDir } from "./ttf";
import { SFX_BY_ID } from "../sfxCatalog";

const ENC = {
  draft: { preset: "veryfast", crf: "26", ab: "128k" },
  standard: { preset: "medium", crf: "21", ab: "192k" },
  high: { preset: "slow", crf: "17", ab: "256k" },
} as const;

export const SFX_VERSION = "v1";
export const sfxFile = (id: string) => abs(`sfx/${SFX_VERSION}-${id}.wav`);

function filterPath(p: string) {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

export function missingSfx(p: Project): string[] {
  const ids = new Set(p.timeline.sfx.filter((s) => s.source.type === "synth").map((s) => (s.source as { sfxId: string }).sfxId));
  return [...ids].filter((id) => SFX_BY_ID.has(id) && !fs.existsSync(sfxFile(id)));
}

export async function renderJob(ctx: JobContext) {
  const pid = ctx.job.projectId!;
  const renderId = String(ctx.job.payload?.renderId);
  const snapFile = path.join(projectDir(pid), "renders", `${renderId}.snapshot.json`);
  const snap = await readJson<Project>(snapFile);
  if (!snap) throw new Error("렌더 스냅샷을 찾을 수 없습니다");
  const setRecord = (patch: Partial<RenderRecord>) =>
    updateProject(pid, (p) => {
      const r = p.renders.find((x) => x.id === renderId);
      if (r) Object.assign(r, patch);
    });

  try {
    const result = await doRender(ctx, snap, renderId);
    await setRecord({ status: "done", file: result.file, size: result.size, duration: result.duration, error: undefined });
    return result;
  } catch (e) {
    const canceled = ctx.signal.aborted || /canceled/.test((e as Error).message);
    await setRecord({ status: canceled ? "canceled" : "failed", error: (e as Error).message });
    throw e;
  }
}

async function doRender(ctx: JobContext, p: Project, renderId: string) {
  const caps = ffmpegCapabilities();
  if (!caps.ok) throw new Error(`FFmpeg를 실행할 수 없습니다: ${caps.error}`);
  const { width: W, height: H, fps } = p.output;
  const outW = even(W), outH = even(H);
  const layout = layoutVideo(p.timeline.video);
  if (!layout.length) throw new Error("타임라인에 영상 클립이 없습니다");
  const total = timelineDuration(p.timeline);
  const cacheDir = ensureDir(path.join(projectDir(p.id), "cache"));
  const renderDir = ensureDir(path.join(projectDir(p.id), "renders"));
  const enc = ENC[p.output.quality];
  const mediaOf = (id: string) => {
    const m = p.media.find((x) => x.id === id);
    if (!m) throw new Error(`미디어 ${id}가 프로젝트에 없습니다`);
    return m;
  };

  // ---- 1. per-clip normalised segments (cached) ----
  ctx.update({ status: "editing", stage: "클립 준비 (변경된 클립만 인코딩)", progress: 0.02 });
  const segments: string[] = [];
  let reused = 0;
  for (let i = 0; i < layout.length; i++) {
    const c = layout[i].clip;
    const m = mediaOf(c.mediaId);
    const key = hashString(stableStringify({ v: 3, m: m.id, size: m.size, in: c.in, out: c.out, z: c.zoom, fx: c.focusX, fy: c.focusY, col: c.color, vol: c.volume, outW, outH, fps, q: p.output.quality }));
    const seg = path.join(cacheDir, `seg-${key}.mp4`);
    if (fs.existsSync(seg) && fs.statSync(seg).size > 0) {
      reused++;
    } else {
      await encodeSegment(c, m, seg + ".part.mp4", outW, outH, fps, enc, ctx, (pp) => ctx.update({ progress: 0.02 + ((i + pp) / layout.length) * 0.45 }));
      await fsp.rename(seg + ".part.mp4", seg);
    }
    segments.push(seg);
    ctx.update({ progress: 0.02 + ((i + 1) / layout.length) * 0.45 });
  }
  ctx.log(`segments: ${segments.length} (reused ${reused} from cache)`);

  // ---- 2. captions → ASS ----
  let assPath: string | null = null;
  if (p.timeline.captions.length) {
    if (!caps.libass) throw new Error("이 FFmpeg에는 libass(자막 렌더러)가 없습니다. Homebrew의 ffmpeg(brew install ffmpeg)를 설치하거나 FFMPEG_PATH를 지정하세요.");
    assPath = path.join(renderDir, `${renderId}.ass`);
    await fsp.writeFile(assPath, buildAss(p.timeline.captions, outW, outH, fps));
  }

  // ---- 3. audio inputs ----
  const audioClips: AudioClip[] = [...p.timeline.music, ...p.timeline.sfx];
  const inputs: string[] = [];
  segments.forEach((s) => inputs.push("-i", s));
  const audioInputIndex: number[] = [];
  for (const a of audioClips) {
    let file: string;
    if (a.source.type === "synth") {
      file = sfxFile(a.source.sfxId);
      if (!fs.existsSync(file)) throw new Error(`효과음 '${a.label ?? a.source.sfxId}' 오디오가 준비되지 않았습니다. 내보내기 화면에서 다시 시도하세요.`);
    } else {
      file = abs(mediaOf(a.source.mediaId).original);
    }
    audioInputIndex.push(inputs.length / 2);
    inputs.push("-i", file);
  }

  // ---- 4. filter graph ----
  const fg: string[] = [];
  let v = "[0:v]", a = "[0:a]";
  for (let i = 1; i < layout.length; i++) {
    const tr = layout[i].transIn;
    const type = layout[i].clip.transition?.type ?? "cut";
    const nv = `[v${i}]`, na = `[a${i}]`;
    if (tr > 0 && type !== "cut" && caps.xfade) {
      fg.push(`${v}[${i}:v]xfade=transition=${type}:duration=${tr.toFixed(3)}:offset=${layout[i].start.toFixed(3)}${nv}`);
      fg.push(`${a}[${i}:a]acrossfade=d=${tr.toFixed(3)}${na}`);
    } else {
      fg.push(`${v}${a}[${i}:v][${i}:a]concat=n=2:v=1:a=1${nv}${na}`);
    }
    v = nv; a = na;
  }
  if (assPath) {
    fg.push(`${v}ass='${filterPath(assPath)}':fontsdir='${filterPath(fontsDir())}'[vsub]`);
    v = "[vsub]";
  }
  const mixIn = [a];
  audioClips.forEach((clip, k) => {
    const idx = audioInputIndex[k];
    const dur = Math.max(0.05, clip.end - clip.start);
    const parts = [`[${idx}:a]atrim=start=${clip.offset.toFixed(3)}:duration=${dur.toFixed(3)}`, "asetpts=PTS-STARTPTS", "aresample=48000", "aformat=channel_layouts=stereo", `volume=${clip.volume.toFixed(3)}`];
    if (clip.fadeIn > 0) parts.push(`afade=t=in:st=0:d=${Math.min(clip.fadeIn, dur / 2).toFixed(3)}`);
    if (clip.fadeOut > 0) parts.push(`afade=t=out:st=${Math.max(0, dur - clip.fadeOut).toFixed(3)}:d=${Math.min(clip.fadeOut, dur / 2).toFixed(3)}`);
    const ms = Math.round(clip.start * 1000);
    parts.push(`adelay=${ms}|${ms}`);
    fg.push(`${parts.join(",")}[m${k}]`);
    mixIn.push(`[m${k}]`);
  });
  const post = [`atrim=duration=${total.toFixed(3)}`];
  if (p.output.loudnorm) post.push("loudnorm=I=-14:TP=-1.5:LRA=11");
  post.push("alimiter=limit=0.95", "aresample=48000");
  if (mixIn.length > 1) fg.push(`${mixIn.join("")}amix=inputs=${mixIn.length}:duration=first:dropout_transition=0:normalize=0,${post.join(",")}[aout]`);
  else fg.push(`${a}${post.join(",")}[aout]`);

  // ---- 5. encode ----
  ctx.update({ status: "rendering", stage: "최종 렌더링", progress: 0.5 });
  const outFile = path.join(renderDir, `${renderId}.mp4`);
  const partFile = path.join(renderDir, `${renderId}.part.mp4`);
  const graphFile = path.join(renderDir, `${renderId}.filter.txt`);
  await fsp.writeFile(graphFile, fg.join(";\n"));
  await runFfmpeg([
    ...inputs,
    "-filter_complex_script", graphFile,
    "-map", v, "-map", "[aout]",
    "-c:v", "libx264", "-preset", enc.preset, "-crf", enc.crf, "-pix_fmt", "yuv420p", "-r", String(fps),
    "-c:a", "aac", "-b:a", enc.ab, "-ar", "48000",
    "-t", total.toFixed(3),
    "-movflags", "+faststart",
    partFile,
  ], { signal: ctx.signal, duration: total, onProgress: (pp) => ctx.update({ progress: 0.5 + pp * 0.48 }) });
  await fsp.rename(partFile, outFile);
  const size = (await fsp.stat(outFile)).size;
  ctx.log(`rendered ${rel(outFile)} (${(size / 1e6).toFixed(1)} MB)`);
  return { file: rel(outFile), size, duration: total, reusedSegments: reused };
}

async function encodeSegment(c: VideoClip, m: MediaAsset, out: string, W: number, H: number, fps: number, enc: (typeof ENC)[keyof typeof ENC], ctx: JobContext, onP: (p: number) => void) {
  const srcW = m.meta?.width ?? W, srcH = m.meta?.height ?? H;
  const fr = computeFraming(srcW, srcH, W, H, c.zoom, c.focusX, c.focusY);
  const dur = Math.max(0.1, c.out - c.in);
  const vf = [
    `scale=${even(fr.scaledW)}:${even(fr.scaledH)}:flags=lanczos`,
    `crop=${W}:${H}:${Math.round(fr.offsetX)}:${Math.round(fr.offsetY)}`,
    "setsar=1",
    gradeToFfmpeg(c.color),
    `fps=${fps}`,
    "format=yuv420p",
  ].filter(Boolean).join(",");
  const args: string[] = [];
  if (m.kind === "image") args.push("-loop", "1", "-t", dur.toFixed(3), "-i", abs(m.original));
  else args.push("-ss", c.in.toFixed(3), "-t", dur.toFixed(3), "-i", abs(m.original));
  const hasAudio = m.kind === "video" && m.meta?.hasAudio;
  if (!hasAudio) args.push("-f", "lavfi", "-t", dur.toFixed(3), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
  args.push(
    "-filter_complex",
    `[0:v]${vf}[v];${hasAudio ? `[0:a]volume=${c.volume.toFixed(3)},aresample=48000,aformat=channel_layouts=stereo,apad[a]` : `[1:a]anull[a]`}`,
    "-map", "[v]", "-map", "[a]",
    "-t", dur.toFixed(3),
    "-c:v", "libx264", "-preset", enc.preset === "slow" ? "medium" : "veryfast", "-crf", String(Number(enc.crf) - 3), "-pix_fmt", "yuv420p",
    "-g", String(fps), "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
    "-f", "mp4", out,
  );
  await runFfmpeg(args, { signal: ctx.signal, duration: dur, onProgress: onP });
}

export async function prepareRender(p: Project, renderId: string) {
  const dir = ensureDir(path.join(projectDir(p.id), "renders"));
  await writeJsonAtomic(path.join(dir, `${renderId}.snapshot.json`), p);
}
