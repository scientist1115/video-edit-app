// Media analysis pipeline (runs as a background job).
// Order matters: metadata first (so the UI can show it immediately), then
// thumbnail, proxy, audio features, scenes, key frames, transcript, vision.
// Video is never sent whole to a model: we send key frames (images) and audio
// chunks only to models whose registry entry says they accept that modality.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { MediaAsset, MediaAnalysis, SceneInfo, TranscriptSegment } from "../types";
import type { JobContext } from "./queue";
import { probe, runFfmpeg } from "./ffmpeg";
import { abs, rel, mediaDir, updateProject, writeJsonAtomic } from "./storage";
import { decodePcm, rmsWindows, silencesFrom, peaksFrom, peaksForWaveform } from "./audioFeatures";
import { chat, extractJson, hasApiKey, candidates, transcribeSTT, AIUnavailableError } from "./openrouter";

const WIN = 0.5;

async function patchMedia(pid: string, mid: string, patch: Partial<MediaAsset>) {
  await updateProject(pid, (p) => {
    const m = p.media.find((x) => x.id === mid);
    if (m) Object.assign(m, patch);
  });
}

export async function analyzeMediaJob(ctx: JobContext) {
  const { projectId: pid, mediaId: mid } = ctx.job;
  if (!pid || !mid) throw new Error("job missing project/media id");
  const { project } = await updateProject(pid, () => {});
  const media = project.media.find((m) => m.id === mid);
  if (!media) throw new Error("media not found");
  const src = abs(media.original);
  const dir = mediaDir(pid, mid);
  const skipAI = !!ctx.job.payload?.skipAI;

  // 1. metadata
  ctx.update({ status: "analyzing", stage: "메타데이터 추출", progress: 0.02 });
  const meta = await probe(src);
  await patchMedia(pid, mid, { meta, status: "processing" });
  ctx.log(`duration ${meta.duration.toFixed(2)}s ${meta.width ?? "-"}x${meta.height ?? "-"} ${meta.fps ?? "-"}fps audio=${meta.hasAudio}`);

  if (media.kind === "image") {
    const out = path.join(dir, "proxy.jpg");
    await runFfmpeg(["-i", src, "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", "-frames:v", "1", out], { signal: ctx.signal });
    await patchMedia(pid, mid, { proxy: rel(out), thumb: rel(out), status: "ready", meta: { ...meta, duration: 5 } });
    return { kind: "image" };
  }

  // 2. thumbnail
  if (meta.hasVideo) {
    ctx.update({ stage: "썸네일 생성", progress: 0.05 });
    const thumb = path.join(dir, "thumb.jpg");
    await runFfmpeg(["-ss", String(Math.min(meta.duration * 0.1, 3)), "-i", src, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5", thumb], { signal: ctx.signal });
    await patchMedia(pid, mid, { thumb: rel(thumb) });
  }

  // 3. proxy (low-res, 1s keyframes for snappy seeking)
  ctx.update({ stage: "미리보기용 프록시 생성", progress: 0.08 });
  let proxy: string;
  if (meta.hasVideo) {
    proxy = path.join(dir, "proxy.mp4");
    const fps = Math.min(30, Math.round(meta.fps || 30));
    const vf = (meta.width ?? 0) >= (meta.height ?? 0) ? "scale=-2:'min(540,ih)'" : "scale='min(540,iw)':-2";
    await runFfmpeg([
      "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-vf", `${vf},fps=${fps},format=yuv420p`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-g", String(fps), "-keyint_min", String(fps), "-sc_threshold", "0",
      "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", proxy,
    ], { signal: ctx.signal, duration: meta.duration, onProgress: (p) => ctx.update({ progress: 0.08 + p * 0.37 }) });
  } else {
    proxy = path.join(dir, "proxy.m4a");
    await runFfmpeg(["-i", src, "-vn", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", proxy], { signal: ctx.signal, duration: meta.duration, onProgress: (p) => ctx.update({ progress: 0.08 + p * 0.37 }) });
  }
  await patchMedia(pid, mid, { proxy: rel(proxy) });

  // 4. audio features
  let energy: number[] = [], silences: MediaAnalysis["silences"] = [], peaks: number[] = [], waveform: number[] = [];
  if (meta.hasAudio) {
    ctx.update({ stage: "오디오 분석 (음량, 무음 구간)", progress: 0.47 });
    const pcm = await decodePcm(proxy, 8000, ctx.signal);
    energy = rmsWindows(pcm, 8000, WIN).map((v) => Math.round(v * 10) / 10);
    silences = silencesFrom(energy, WIN);
    peaks = peaksFrom(energy, WIN);
    waveform = peaksForWaveform(pcm, 8000, Math.max(0.05, meta.duration / 3000));
    await patchMedia(pid, mid, { waveform });
  }

  // 5. scenes
  const analysis: MediaAnalysis = {
    scenes: [], silences, energy, peaks, transcript: [],
    transcriptStatus: meta.hasAudio ? "pending" : "skipped",
    visionStatus: meta.hasVideo ? "pending" : "skipped",
    analyzedAt: Date.now(),
  };
  if (meta.hasVideo) {
    ctx.update({ stage: "장면 전환 감지", progress: 0.52 });
    const cuts: number[] = [];
    await runFfmpeg(["-i", proxy, "-an", "-vf", "fps=6,scale=192:-2,select='gt(scene,0.3)',showinfo", "-f", "null", "-"], {
      signal: ctx.signal, duration: meta.duration,
      onProgress: (p) => ctx.update({ progress: 0.52 + p * 0.1 }),
      onLine: (l) => { const m = l.match(/pts_time:([\d.]+)/); if (m) cuts.push(Number(m[1])); },
    });
    analysis.scenes = buildScenes(cuts, meta.duration);
    ctx.log(`${cuts.length} cuts → ${analysis.scenes.length} scenes`);

    // 6. key frames
    ctx.update({ stage: "장면별 대표 프레임 추출", progress: 0.63 });
    const framesDir = path.join(dir, "frames");
    fs.mkdirSync(framesDir, { recursive: true });
    for (let i = 0; i < analysis.scenes.length; i++) {
      const s = analysis.scenes[i];
      const t = s.start + (s.end - s.start) * 0.5;
      const f = path.join(framesDir, `scene-${String(i).padStart(3, "0")}.jpg`);
      await runFfmpeg(["-ss", t.toFixed(2), "-i", proxy, "-frames:v", "1", "-vf", "scale=384:-2", "-q:v", "6", f], { signal: ctx.signal });
      s.thumb = rel(f);
      ctx.update({ progress: 0.63 + (0.1 * (i + 1)) / analysis.scenes.length });
    }
  }
  await patchMedia(pid, mid, { analysis: { ...analysis } });

  // 7. transcript
  if (meta.hasAudio && !skipAI) {
    ctx.update({ stage: "음성 전사", progress: 0.75 });
    try {
      const r = await transcribe(proxy, meta.duration, dir, ctx);
      analysis.transcript = r.segments;
      analysis.transcriptStatus = r.status;
      analysis.transcriptNote = r.note;
    } catch (e) {
      analysis.transcriptStatus = "failed";
      analysis.transcriptNote = (e as Error).message;
      ctx.log(`transcript failed: ${(e as Error).message}`, "warn");
    }
    await patchMedia(pid, mid, { analysis: { ...analysis } });
  } else if (skipAI) analysis.transcriptStatus = "skipped";

  // 8. vision on key frames
  if (meta.hasVideo && analysis.scenes.length && !skipAI) {
    ctx.update({ stage: "대표 프레임 이미지 분석", progress: 0.88 });
    try {
      const r = await describeScenes(analysis.scenes, ctx);
      analysis.visionStatus = r.status;
      analysis.visionNote = r.note;
      if (r.summary) analysis.summary = r.summary;
      if (r.mood) analysis.mood = r.mood;
    } catch (e) {
      analysis.visionStatus = "failed";
      analysis.visionNote = (e as Error).message;
    }
  } else if (skipAI) analysis.visionStatus = "skipped";

  analysis.analyzedAt = Date.now();
  await writeJsonAtomic(path.join(dir, "analysis.json"), analysis);
  await patchMedia(pid, mid, { analysis, status: "ready" });
  return { scenes: analysis.scenes.length, transcript: analysis.transcriptStatus, vision: analysis.visionStatus };
}

function buildScenes(cuts: number[], duration: number): SceneInfo[] {
  const bounds = [0, ...cuts.filter((c) => c > 0.5 && c < duration - 0.5), duration];
  let scenes: SceneInfo[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const s = bounds[i], e = bounds[i + 1];
    if (scenes.length && e - s < 1.0) scenes[scenes.length - 1].end = e;
    else scenes.push({ start: s, end: e });
  }
  // long uniform shots: split for better sampling (max ~8s per segment)
  const split: SceneInfo[] = [];
  for (const sc of scenes) {
    const len = sc.end - sc.start;
    const parts = Math.max(1, Math.ceil(len / 8));
    for (let k = 0; k < parts; k++) split.push({ start: sc.start + (len * k) / parts, end: sc.start + (len * (k + 1)) / parts });
  }
  scenes = split;
  // cap at 40 by merging the shortest neighbours
  while (scenes.length > 40) {
    let mi = 0;
    for (let i = 1; i < scenes.length - 1; i++) if (scenes[i].end - scenes[i].start < scenes[mi].end - scenes[mi].start) mi = i;
    const j = mi === scenes.length - 1 ? mi - 1 : mi;
    scenes[j] = { start: scenes[j].start, end: scenes[j + 1].end };
    scenes.splice(j + 1, 1);
  }
  return scenes.map((s) => ({ start: round(s.start), end: round(s.end) }));
}
const round = (n: number) => Math.round(n * 100) / 100;

async function transcribe(proxy: string, duration: number, dir: string, ctx: JobContext): Promise<{ segments: TranscriptSegment[]; status: MediaAnalysis["transcriptStatus"]; note?: string }> {
  if (!hasApiKey()) return { segments: [], status: "unavailable", note: "OPENROUTER_API_KEY가 없어 음성 전사를 건너뛰었습니다." };
  const useStt = !!process.env.OPENROUTER_STT_MODEL;
  const audioModels = useStt ? [] : await candidates("transcribe");
  if (!useStt && !audioModels.length) return { segments: [], status: "unavailable", note: "오디오 입력을 지원하는 무료 모델이 현재 없습니다. OPENROUTER_STT_MODEL(예: openai/whisper-1, 유료)을 설정하면 전사할 수 있습니다." };
  const CHUNK = 40;
  const segments: TranscriptSegment[] = [];
  const tmp = path.join(dir, "stt");
  fs.mkdirSync(tmp, { recursive: true });
  let failures = 0;
  const chunks = Math.ceil(duration / CHUNK);
  for (let i = 0; i < chunks; i++) {
    if (ctx.signal.aborted) throw new Error("canceled");
    const t0 = i * CHUNK;
    const f = path.join(tmp, `chunk-${i}.mp3`);
    await runFfmpeg(["-ss", String(t0), "-t", String(CHUNK), "-i", proxy, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", f], { signal: ctx.signal });
    const b64 = (await fsp.readFile(f)).toString("base64");
    try {
      if (useStt) {
        const r = await transcribeSTT(b64, "mp3", ctx.signal);
        for (const s of r?.segments ?? []) segments.push({ start: round(t0 + s.start), end: round(t0 + s.end), text: s.text.trim(), speaker: s.speaker });
      } else {
        const r = await chat({
          role: "transcribe",
          json: true,
          maxTokens: 1500,
          temperature: 0,
          signal: ctx.signal,
          messages: [
            { role: "system", content: "You are a precise speech transcriber. Return ONLY JSON." },
            { role: "user", content: [
              { type: "text", text: `Transcribe this ${CHUNK}-second audio clip in its original language (usually Korean). Return {"segments":[{"start":seconds,"end":seconds,"text":"..."}]} with timestamps relative to the clip start, one segment per sentence or phrase (max ~6s each). Return {"segments":[]} if there is no speech.` },
              { type: "input_audio", input_audio: { data: b64, format: "mp3" } },
            ] },
          ],
        });
        const j = extractJson<{ segments?: { start: number; end: number; text: string }[] }>(r.text);
        for (const s of j.segments ?? []) {
          const st = Number(s.start), en = Number(s.end);
          if (!s.text || !Number.isFinite(st)) continue;
          segments.push({ start: round(t0 + Math.max(0, st)), end: round(t0 + Math.min(CHUNK, Number.isFinite(en) ? en : st + 3)), text: String(s.text).trim() });
        }
      }
    } catch (e) {
      failures++;
      ctx.log(`chunk ${i} transcription failed: ${(e as Error).message}`, "warn");
      if (e instanceof AIUnavailableError && failures >= 2) break;
    }
    ctx.update({ progress: 0.75 + (0.12 * (i + 1)) / chunks });
  }
  await fsp.rm(tmp, { recursive: true, force: true });
  if (!segments.length && failures) return { segments, status: "failed", note: `전사 모델 호출이 실패했습니다 (${failures}/${chunks}개 구간).` };
  return { segments, status: "done", note: failures ? `${failures}개 구간은 전사하지 못했습니다.` : undefined };
}

async function describeScenes(scenes: SceneInfo[], ctx: JobContext): Promise<{ status: MediaAnalysis["visionStatus"]; note?: string; summary?: string; mood?: string }> {
  if (!hasApiKey()) return { status: "unavailable", note: "OPENROUTER_API_KEY가 없어 이미지 분석을 건너뛰었습니다." };
  if (!(await candidates("vision")).length) return { status: "unavailable", note: "이미지 입력을 지원하는 무료 모델을 찾지 못했습니다." };
  const BATCH = 6;
  let done = 0, failed = 0;
  const moods: string[] = [];
  const descs: string[] = [];
  for (let b = 0; b < scenes.length; b += BATCH) {
    const batch = scenes.slice(b, b + BATCH);
    const parts: ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] = [
      { type: "text", text: `다음은 한 영상의 장면별 대표 프레임 ${batch.length}장입니다 (순서대로 index ${b}~${b + batch.length - 1}). 각 프레임에 대해 JSON으로 답하세요: {"frames":[{"index":번호,"description":"장면 핵심 내용 한 문장(한국어)","subjects":["주요 인물/사물"],"mood":"분위기 한 단어","highlight":0~1(강조할 만한 정도),"captionArea":"top|bottom|center (자막이 얼굴/중요 요소를 가리지 않는 위치)"}]}` },
    ];
    for (const s of batch) {
      if (!s.thumb) continue;
      const data = await fsp.readFile(abs(s.thumb));
      parts.push({ type: "text", text: `index ${scenes.indexOf(s)} (${s.start.toFixed(1)}–${s.end.toFixed(1)}초)` });
      parts.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${data.toString("base64")}` } });
    }
    try {
      const r = await chat({ role: "vision", json: true, maxTokens: 1400, temperature: 0.2, signal: ctx.signal, messages: [{ role: "user", content: parts }] });
      const j = extractJson<{ frames?: { index: number; description?: string; subjects?: string[]; mood?: string; highlight?: number; captionArea?: string }[] }>(r.text);
      for (const f of j.frames ?? []) {
        const s = scenes[Number(f.index)];
        if (!s) continue;
        s.description = f.description;
        s.subjects = Array.isArray(f.subjects) ? f.subjects.slice(0, 6).map(String) : undefined;
        s.mood = f.mood;
        s.highlight = typeof f.highlight === "number" ? Math.max(0, Math.min(1, f.highlight)) : undefined;
        s.captionArea = f.captionArea === "top" || f.captionArea === "center" ? f.captionArea : "bottom";
        if (f.mood) moods.push(f.mood);
        if (f.description) descs.push(f.description);
        done++;
      }
    } catch (e) {
      failed++;
      ctx.log(`vision batch failed: ${(e as Error).message}`, "warn");
      if (e instanceof AIUnavailableError && failed >= 2) break;
    }
    ctx.update({ progress: 0.88 + (0.1 * Math.min(scenes.length, b + BATCH)) / scenes.length });
  }
  const mood = mostCommon(moods);
  if (!done) return { status: "failed", note: "이미지 분석 모델 호출이 모두 실패했습니다." };
  return { status: "done", mood, summary: descs.slice(0, 6).join(" "), note: failed ? `${failed}개 묶음은 분석하지 못했습니다.` : undefined };
}

function mostCommon(a: string[]) {
  const m = new Map<string, number>();
  a.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1));
  return [...m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
}
