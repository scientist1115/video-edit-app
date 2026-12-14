import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { abs, ensureDir, readJson, writeJsonAtomic, withLock, updateProject, mediaDir, rel, updateLibrary, loadProject } from "./storage";
import { createHash } from "node:crypto";
import { enqueue } from "./queue";
import { uid } from "../id";
import type { MediaAsset, MediaKind, LibraryTrack } from "../types";

// Chunked, resumable uploads. The client asks for a session, PUTs chunks by
// index (any order, retry-safe), can query which chunks already arrived, and
// finally completes. Nothing is buffered in memory beyond one chunk.
export const CHUNK_SIZE = 8 * 1024 * 1024;

export interface UploadSession {
  id: string;
  target: "project" | "library";
  projectId?: string;
  name: string;
  size: number;
  mime: string;
  fingerprint: string;
  chunkSize: number;
  totalChunks: number;
  received: number[];
  createdAt: number;
  completed?: { mediaId?: string; trackId?: string; duplicate?: boolean };
  rightsConfirmed?: boolean;
}

const dir = (id: string) => abs(`uploads/${id}`);
const metaFile = (id: string) => path.join(dir(id), "meta.json");
const dataFile = (id: string) => path.join(dir(id), "data.bin");

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi|mts|m2ts|3gp)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|aiff?|wma)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|bmp)$/i;

export function kindOf(name: string, mime: string): MediaKind | null {
  if (mime.startsWith("video/") || VIDEO_EXT.test(name)) return "video";
  if (mime.startsWith("audio/") || AUDIO_EXT.test(name)) return "audio";
  if (mime.startsWith("image/") || IMAGE_EXT.test(name)) return "image";
  return null;
}

export async function loadSession(id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("invalid id");
  return readJson<UploadSession>(metaFile(id));
}

export async function initUpload(body: { target: "project" | "library"; projectId?: string; name: string; size: number; mime: string; fingerprint: string; rightsConfirmed?: boolean }) {
  const kind = kindOf(body.name, body.mime || "");
  if (!kind) throw new Error(`지원하지 않는 파일 형식입니다: ${body.name}`);
  if (body.target === "library" && kind !== "audio") throw new Error("음악 라이브러리에는 오디오 파일만 가져올 수 있습니다");
  if (!(body.size > 0)) throw new Error("빈 파일입니다");
  // resume: reuse an unfinished session for the same file & target
  const root = ensureDir(abs("uploads"));
  for (const id of await fsp.readdir(root).catch(() => [])) {
    const s = await readJson<UploadSession>(path.join(root, id, "meta.json"));
    if (s && !s.completed && s.fingerprint === body.fingerprint && s.target === body.target && s.projectId === body.projectId && s.size === body.size) return s;
  }
  const s: UploadSession = {
    id: uid("up"), target: body.target, projectId: body.projectId, name: body.name.slice(0, 200), size: body.size,
    mime: body.mime || "application/octet-stream", fingerprint: body.fingerprint, chunkSize: CHUNK_SIZE,
    totalChunks: Math.ceil(body.size / CHUNK_SIZE), received: [], createdAt: Date.now(), rightsConfirmed: body.rightsConfirmed,
  };
  ensureDir(dir(s.id));
  const fh = await fsp.open(dataFile(s.id), "w");
  await fh.truncate(s.size);
  await fh.close();
  await writeJsonAtomic(metaFile(s.id), s);
  return s;
}

export async function writeChunk(id: string, index: number, body: ReadableStream<Uint8Array> | null) {
  const s = await loadSession(id);
  if (!s) throw new Error("upload not found");
  if (s.completed) return s;
  if (!Number.isInteger(index) || index < 0 || index >= s.totalChunks) throw new Error("invalid chunk index");
  if (!body) throw new Error("empty chunk");
  const expected = Math.min(s.chunkSize, s.size - index * s.chunkSize);
  const fh = await fsp.open(dataFile(id), "r+");
  let written = 0;
  try {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (written + value.byteLength > expected) throw new Error("chunk larger than expected");
      await fh.write(value, 0, value.byteLength, index * s.chunkSize + written);
      written += value.byteLength;
    }
  } finally {
    await fh.close();
  }
  if (written !== expected) throw new Error(`chunk ${index} incomplete (${written}/${expected} bytes)`);
  return withLock(`upload:${id}`, async () => {
    const cur = (await loadSession(id))!;
    if (!cur.received.includes(index)) cur.received.push(index);
    cur.received.sort((a, b) => a - b);
    await writeJsonAtomic(metaFile(id), cur);
    return cur;
  });
}

export async function completeUpload(id: string) {
  return withLock(`upload:${id}`, async () => {
    const s = await loadSession(id);
    if (!s) throw new Error("upload not found");
    if (s.completed) return s;
    const missing = Array.from({ length: s.totalChunks }, (_, i) => i).filter((i) => !s.received.includes(i));
    if (missing.length) throw new Error(`누락된 조각이 있습니다: ${missing.slice(0, 10).join(", ")}`);
    const stat = await fsp.stat(dataFile(id));
    if (stat.size !== s.size) throw new Error("파일 크기가 일치하지 않습니다");
    const ext = (path.extname(s.name) || "").toLowerCase().replace(/[^.a-z0-9]/g, "");
    const kind = kindOf(s.name, s.mime)!;

    if (s.target === "library") {
      const trackId = uid("trk");
      const destRel = `library/${trackId}${ext}`;
      ensureDir(abs("library"));
      await fsp.rename(dataFile(id), abs(destRel));
      const track: LibraryTrack = { id: trackId, name: s.name.replace(/\.[^.]+$/, ""), file: destRel, size: s.size, mime: s.mime, format: ext.replace(".", ""), duration: 0, favorite: false, createdAt: Date.now(), rightsConfirmed: !!s.rightsConfirmed, status: "processing" };
      await updateLibrary((l) => { l.push(track); });
      await enqueue("music-analyze", { libraryId: trackId, stage: "음악 분석 대기" });
      s.completed = { trackId };
    } else {
      const pid = s.projectId!;
      const hash = await sampleHash(dataFile(id), s.size);
      // serialize per project so two copies finishing together can't both pass the check
      const done = await withLock(`media-add:${pid}`, async () => {
        const existing = (await loadProject(pid))?.media.find((m) => m.contentHash === hash && m.status !== "failed");
        if (existing) {
          await fsp.rm(dataFile(id), { force: true });
          return { mediaId: existing.id, duplicate: true };
        }
        const mediaId = uid("m");
        const d = mediaDir(pid, mediaId);
        const dest = path.join(d, `original${ext}`);
        await fsp.rename(dataFile(id), dest);
        const job = await enqueue("analyze", { projectId: pid, mediaId, stage: "분석 대기" });
        const m: MediaAsset = { id: mediaId, kind, name: s.name, size: s.size, mime: s.mime, createdAt: Date.now(), status: "processing", original: rel(dest), jobId: job.id, contentHash: hash };
        await updateProject(pid, (p) => { p.media.push(m); });
        return { mediaId };
      });
      s.completed = done;
    }
    await writeJsonAtomic(metaFile(id), s);
    // keep meta for idempotent completes; drop leftovers
    if (fs.existsSync(dataFile(id))) await fsp.rm(dataFile(id), { force: true });
    return s;
  });
}

export async function abortUpload(id: string) {
  const s = await loadSession(id);
  if (!s) return;
  await fsp.rm(dir(id), { recursive: true, force: true });
}


/** Hash of size + three 1 MB samples (start, middle, end). Byte-identical copies
 *  (e.g. Finder's "clip 2.mp4") always match; reading 3 MB keeps it fast for
 *  multi-GB camera files. */
async function sampleHash(file: string, size: number) {
  const h = createHash("sha1");
  h.update(String(size));
  const fh = await fsp.open(file, "r");
  try {
    const SAMPLE = 1024 * 1024;
    for (const pos of [0, Math.max(0, Math.floor(size / 2) - SAMPLE / 2), Math.max(0, size - SAMPLE)]) {
      const buf = Buffer.alloc(Math.min(SAMPLE, size));
      const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
      h.update(buf.subarray(0, bytesRead));
    }
  } finally { await fh.close(); }
  return h.digest("hex");
}
