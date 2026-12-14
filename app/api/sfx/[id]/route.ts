import type { NextRequest } from "next/server";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { sfxFile } from "@/lib/server/render";
import { SFX_BY_ID } from "@/lib/sfxCatalog";
import { ensureDir } from "@/lib/server/storage";
import { guard, json, fail } from "@/lib/server/http";

// The browser renders each Web Audio SFX recipe offline to WAV and uploads it
// once, so the exported video uses exactly the sound the user previewed.
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/sfx/[id]">) {
  const { id } = await ctx.params;
  return json({ exists: SFX_BY_ID.has(id) && fs.existsSync(sfxFile(id)) });
}

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/sfx/[id]">) {
  const { id } = await ctx.params;
  return guard(async () => {
    if (!SFX_BY_ID.has(id)) return fail("unknown sfx", 404);
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.length > 20 * 1024 * 1024) return fail("invalid wav");
    const f = sfxFile(id);
    ensureDir(path.dirname(f));
    await fsp.writeFile(f, buf);
    return json({ ok: true });
  });
}
