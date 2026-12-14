import type { NextRequest } from "next/server";
import { loadProject, updateProject, deleteProject } from "@/lib/server/storage";
import { listJobs, cancelJob } from "@/lib/server/queue";
import { guard, json, fail } from "@/lib/server/http";
import type { Project } from "@/lib/types";
import { applyOutputSize } from "@/lib/engine";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const p = await loadProject(id);
    if (!p) return fail("project not found", 404);
    const jobs = await listJobs((j) => j.projectId === id);
    return json({ project: p, jobs: jobs.slice(0, 150).map((j) => ({ ...j, log: j.log.slice(-20) })) });
  });
}

// The editor owns timeline/output/name. Server-owned fields (chat, media,
// analysis, plans, renders) are never overwritten by client saves.
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const body = (await req.json()) as Partial<Pick<Project, "timeline" | "output" | "name">> & { baseVersion?: number };
    const { project } = await updateProject(id, (p) => {
      if (body.timeline) p.timeline = body.timeline;
      if (body.output) { p.output = { ...p.output, ...body.output }; applyOutputSize(p); }
      if (typeof body.name === "string" && body.name.trim()) p.name = body.name.trim().slice(0, 80);
    });
    return json({ version: project.version, updatedAt: project.updatedAt, output: project.output });
  });
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    for (const j of await listJobs((j) => j.projectId === id)) await cancelJob(j.id);
    await deleteProject(id);
    return json({ ok: true });
  });
}
