import type { NextRequest } from "next/server";
import { loadSession, writeChunk, completeUpload, abortUpload } from "@/lib/server/uploads";
import { guard, json, fail } from "@/lib/server/http";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    const s = await loadSession(id);
    return s ? json({ session: s }) : fail("upload not found", 404);
  });
}

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) {
  const { id } = await ctx.params;
  const index = Number(req.nextUrl.searchParams.get("index"));
  return guard(async () => {
    const s = await writeChunk(id, index, req.body);
    return json({ received: s.received.length, total: s.totalChunks });
  });
}

export async function POST(_req: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => json({ session: await completeUpload(id) }));
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => { await abortUpload(id); return json({ ok: true }); });
}
