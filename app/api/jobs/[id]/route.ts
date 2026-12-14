import type { NextRequest } from "next/server";
import { getJob, cancelJob, retryJob } from "@/lib/server/queue";
import { updateProject } from "@/lib/server/storage";
import { guard, json, fail } from "@/lib/server/http";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/jobs/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const j = await getJob(id);
    return j ? json({ job: j }) : fail("job not found", 404);
  });
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/jobs/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const j = await cancelJob(id);
    if (!j) return fail("job not found", 404);
    if (j.type === "analyze" && j.projectId && j.mediaId) await updateProject(j.projectId, (p) => { const m = p.media.find((x) => x.id === j.mediaId); if (m && m.status !== "ready") { m.status = "failed"; m.error = "분석이 취소되었습니다"; } });
    if (j.type === "render" && j.projectId) await updateProject(j.projectId, (p) => { const r = p.renders.find((x) => x.jobId === j.id); if (r) r.status = "canceled"; });
    return json({ job: j });
  });
}

// POST = retry a failed/canceled job (renders resume from the saved snapshot and cached segments)
export async function POST(_req: NextRequest, ctx: RouteContext<"/api/jobs/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const j = await retryJob(id);
    if (!j) return fail("job not found", 404);
    if (j.type === "analyze" && j.projectId && j.mediaId) await updateProject(j.projectId, (p) => { const m = p.media.find((x) => x.id === j.mediaId); if (m) { m.status = "processing"; m.error = undefined; } });
    if (j.type === "render" && j.projectId) await updateProject(j.projectId, (p) => { const r = p.renders.find((x) => x.jobId === j.id); if (r) { r.status = "queued"; r.error = undefined; } });
    return json({ job: j });
  });
}
