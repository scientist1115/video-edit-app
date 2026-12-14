import type { NextRequest } from "next/server";
import fsp from "node:fs/promises";
import { updateProject, loadLibrary, abs, mediaDir } from "@/lib/server/storage";
import { listJobs, cancelJob } from "@/lib/server/queue";
import { guard, json, fail } from "@/lib/server/http";
import { uid } from "@/lib/id";
import type { MediaAsset } from "@/lib/types";

// POST {trackId}: link a music-library track into the project (no copy; the
// library file is the original). DELETE ?mediaId=: remove media + its files.
export async function POST(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/media">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const { trackId } = (await req.json()) as { trackId: string };
    const t = (await loadLibrary()).find((x) => x.id === trackId);
    if (!t) return fail("track not found", 404);
    const { result } = await updateProject(id, (p) => {
      const existing = p.media.find((m) => m.libraryId === trackId);
      if (existing) return existing;
      const m: MediaAsset = {
        id: uid("m"), kind: "audio", name: t.name, size: t.size, mime: t.mime, createdAt: Date.now(),
        status: "ready", original: t.file, proxy: t.file, libraryId: t.id,
        meta: { duration: t.duration, hasAudio: true, hasVideo: false, audioCodec: t.format },
      };
      p.media.push(m);
      return m;
    });
    return json({ media: result });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/media">) {
  const { id } = await ctx.params;
  const mediaId = req.nextUrl.searchParams.get("mediaId") ?? "";
  return guard(async () => {
    for (const j of await listJobs((j) => j.projectId === id && j.mediaId === mediaId)) await cancelJob(j.id);
    const { result: removed } = await updateProject(id, (p) => {
      const m = p.media.find((x) => x.id === mediaId);
      p.media = p.media.filter((x) => x.id !== mediaId);
      p.timeline.video = p.timeline.video.filter((c) => c.mediaId !== mediaId);
      p.timeline.music = p.timeline.music.filter((c) => !(c.source.type === "media" && c.source.mediaId === mediaId));
      p.timeline.sfx = p.timeline.sfx.filter((c) => !(c.source.type === "media" && c.source.mediaId === mediaId));
      return m;
    });
    if (removed && !removed.libraryId) await fsp.rm(mediaDir(id, mediaId), { recursive: true, force: true }).catch(() => {});
    void abs;
    return json({ ok: true });
  });
}
