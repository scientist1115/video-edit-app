import type { NextRequest } from "next/server";
import fsp from "node:fs/promises";
import { updateLibrary, abs } from "@/lib/server/storage";
import { guard, json, fail } from "@/lib/server/http";

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/library/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const body = (await req.json()) as { favorite?: boolean; name?: string };
    const t = await updateLibrary((l) => {
      const t = l.find((x) => x.id === id);
      if (t) { if (body.favorite !== undefined) t.favorite = body.favorite; if (body.name) t.name = body.name.slice(0, 120); }
      return t;
    });
    return t ? json({ track: t }) : fail("track not found", 404);
  });
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/library/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const t = await updateLibrary((l) => {
      const i = l.findIndex((x) => x.id === id);
      return i >= 0 ? l.splice(i, 1)[0] : null;
    });
    if (!t) return fail("track not found", 404);
    await fsp.rm(abs(t.file), { force: true });
    return json({ ok: true });
  });
}
