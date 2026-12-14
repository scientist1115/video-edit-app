import type { JobContext } from "./queue";
import { abs, updateLibrary } from "./storage";
import { probe } from "./ffmpeg";
import { decodePcm, rmsWindows, estimateTempo } from "./audioFeatures";

// Music library analysis: duration, loudness, energy, dynamics, tempo.
// These features let the AI recommend tracks that fit the video's mood.
export async function musicAnalyzeJob(ctx: JobContext) {
  const id = ctx.job.libraryId!;
  const track = (await updateLibrary((l) => l.find((t) => t.id === id)))!;
  if (!track) throw new Error("track not found");
  ctx.update({ stage: "음악 메타데이터", progress: 0.1 });
  const meta = await probe(abs(track.file));
  ctx.update({ stage: "음악 특성 분석", progress: 0.4 });
  const pcm = await decodePcm(abs(track.file), 11025, ctx.signal, 180);
  const rms = rmsWindows(pcm, 11025, 0.5).filter((v) => v > -80);
  const mean = rms.reduce((a, b) => a + b, 0) / Math.max(1, rms.length);
  const sorted = [...rms].sort((a, b) => a - b);
  const dynamics = (sorted[Math.floor(sorted.length * 0.95)] ?? mean) - (sorted[Math.floor(sorted.length * 0.1)] ?? mean);
  const tempo = estimateTempo(pcm, 11025);
  const energy = Math.max(0, Math.min(1, (mean + 35) / 25));
  await updateLibrary((l) => {
    const t = l.find((x) => x.id === id);
    if (t) {
      t.duration = meta.duration;
      t.format = meta.audioCodec ?? t.format;
      t.features = { loudness: Math.round(mean * 10) / 10, energy: Math.round(energy * 100) / 100, tempo, dynamics: Math.round(dynamics * 10) / 10 };
      t.status = "ready";
    }
  });
  return { duration: meta.duration, tempo, energy };
}
