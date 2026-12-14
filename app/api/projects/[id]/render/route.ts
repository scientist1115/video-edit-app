import type { NextRequest } from "next/server";
import { updateProject, loadProject } from "@/lib/server/storage";
import { enqueue } from "@/lib/server/queue";
import { prepareRender, missingSfx } from "@/lib/server/render";
import { guard, json, fail } from "@/lib/server/http";
import { uid } from "@/lib/id";
import { hashString, stableStringify, timelineDuration } from "@/lib/timeline";
import { applyOutputSize } from "@/lib/engine";
import type { RenderRecord, OutputSettings } from "@/lib/types";

export async function POST(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/render">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const body = (await req.json().catch(() => ({}))) as { output?: Partial<OutputSettings> };
    const p0 = await loadProject(id);
    if (!p0) return fail("project not found", 404);
    if (!p0.timeline.video.length) return fail("타임라인에 영상 클립이 없습니다");
    const missing = missingSfx(p0);
    if (missing.length) return json({ error: "sfx_missing", missing }, 409);
    const renderId = uid("r");
    const { project } = await updateProject(id, (p) => {
      if (body.output) { p.output = { ...p.output, ...body.output }; applyOutputSize(p); }
    });
    await prepareRender(project, renderId);
    const job = await enqueue("render", { projectId: id, payload: { renderId }, stage: "렌더링 대기 중" });
    const rec: RenderRecord = {
      id: renderId, jobId: job.id, createdAt: Date.now(), status: "queued", settings: project.output,
      timelineHash: hashString(stableStringify(project.timeline)), duration: timelineDuration(project.timeline),
    };
    await updateProject(id, (p) => { p.renders.unshift(rec); });
    return json({ render: rec, job }, 201);
  });
}
