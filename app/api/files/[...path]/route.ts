import type { NextRequest } from "next/server";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { abs } from "@/lib/server/storage";
import { fail } from "@/lib/server/http";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".flac": "audio/flac", ".opus": "audio/ogg",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
  ".json": "application/json", ".ass": "text/plain; charset=utf-8",
};

// Serves storage files with HTTP Range support so <video> can seek without
// downloading whole files. ?download=name forces a download.
export async function GET(req: NextRequest, ctx: RouteContext<"/api/files/[...path]">) {
  const { path: parts } = await ctx.params;
  let file: string;
  try { file = abs(parts.map(decodeURIComponent).join("/")); } catch { return fail("bad path", 400); }
  if (/[\\/](uploads|jobs\.json|settings\.json)/.test(file)) return fail("forbidden", 403);
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.isFile()) return fail("not found", 404);
  const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const headers: Record<string, string> = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" };
  const dl = req.nextUrl.searchParams.get("download");
  if (dl) headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(dl)}`;
  const range = req.headers.get("range");
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    let start = m?.[1] ? Number(m[1]) : 0;
    let end = m?.[2] ? Number(m[2]) : st.size - 1;
    if (!m?.[1] && m?.[2]) { start = Math.max(0, st.size - Number(m[2])); end = st.size - 1; }
    end = Math.min(end, st.size - 1, start + 16 * 1024 * 1024 - 1);
    if (start >= st.size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${st.size}` } });
    const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Content-Length": String(end - start + 1) } });
  }
  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, { status: 200, headers: { ...headers, "Content-Length": String(st.size) } });
}
