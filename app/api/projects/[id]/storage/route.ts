import type { NextRequest } from "next/server";
import fsp from "node:fs/promises";
import { loadProject, abs, projectDir, dirSize } from "@/lib/server/storage";
import { guard, json, fail } from "@/lib/server/http";
import path from "node:path";

// Project storage overview: originals, proxies, renders, cache, data.
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/projects/[id]/storage">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const p = await loadProject(id);
    if (!p) return fail("project not found", 404);
    const size = async (rel?: string) => (rel ? (await fsp.stat(abs(rel)).catch(() => ({ size: 0 }))).size : 0);
    const media = await Promise.all(p.media.map(async (m) => ({ id: m.id, name: m.name, kind: m.kind, original: m.original, originalSize: await size(m.original), proxy: m.proxy, proxySize: m.libraryId ? 0 : await size(m.proxy), library: !!m.libraryId, status: m.status })));
    const renders = await Promise.all(p.renders.map(async (r) => ({ ...r, fileSize: await size(r.file) })));
    const dir = projectDir(id);
    return json({
      media, renders,
      cacheSize: await dirSize(path.join(dir, "cache")),
      totalSize: await dirSize(dir),
      dataSize: await size(`projects/${id}/project.json`),
    });
  });
}

// DELETE: clear the incremental render cache.
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/projects/[id]/storage">) {
  const { id } = await ctx.params;
  return guard(async () => {
    await fsp.rm(path.join(projectDir(id), "cache"), { recursive: true, force: true });
    return json({ ok: true });
  });
}
