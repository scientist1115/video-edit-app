import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Project, ProjectSummary, LibraryTrack } from "../types";
import { emptyTimeline, defaultOutput } from "../timeline";
import { uid } from "../id";

// Server-side persistent storage. Everything lives under STORAGE_DIR:
//   projects/<id>/project.json        structured project data (source of truth)
//   projects/<id>/media/<mediaId>/    original + proxy + thumbs + analysis
//   projects/<id>/renders/            finished exports
//   projects/<id>/cache/              per-clip render segments (incremental)
//   library/                          imported music
//   uploads/<uploadId>/               in-flight chunked uploads
//   jobs.json                         background job queue state
export const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), "storage"));

export function abs(rel: string) {
  const p = path.resolve(STORAGE_ROOT, rel);
  if (!p.startsWith(STORAGE_ROOT + path.sep) && p !== STORAGE_ROOT) throw new Error("path escapes storage root");
  return p;
}
export function rel(absPath: string) {
  return path.relative(STORAGE_ROOT, absPath).split(path.sep).join("/");
}
export function ensureDir(d: string) {
  fs.mkdirSync(d, { recursive: true });
  return d;
}
export const projectDir = (id: string) => abs(`projects/${safeId(id)}`);
export const mediaDir = (pid: string, mid: string) => ensureDir(abs(`projects/${safeId(pid)}/media/${safeId(mid)}`));

export function safeId(id: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new Error("invalid id");
  return id;
}

export async function writeJsonAtomic(file: string, data: unknown) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 1));
  await fsp.rename(tmp, file);
}

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

// ---- per-key async mutex so read-modify-write cycles never interleave ----
const locks = new Map<string, Promise<unknown>>();
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => (release = r));
  const chain = prev.then(() => next);
  locks.set(key, chain);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === chain) locks.delete(key);
  }
}

const projectFile = (id: string) => path.join(projectDir(id), "project.json");

export async function loadProject(id: string): Promise<Project | null> {
  return readJson<Project>(projectFile(id));
}

export async function saveProject(p: Project) {
  p.updatedAt = Date.now();
  p.version = (p.version ?? 0) + 1;
  await writeJsonAtomic(projectFile(p.id), p);
  return p;
}

/** Locked read-modify-write. The mutator may return a value. */
export async function updateProject<T = void>(id: string, fn: (p: Project) => T | Promise<T>): Promise<{ project: Project; result: T }> {
  return withLock(`project:${id}`, async () => {
    const p = await loadProject(id);
    if (!p) throw new Error(`project ${id} not found`);
    const result = await fn(p);
    await saveProject(p);
    return { project: p, result };
  });
}

export async function createProject(name?: string): Promise<Project> {
  const id = uid("p");
  const now = Date.now();
  const p: Project = {
    id,
    name: name?.trim() || "새 프로젝트",
    createdAt: now,
    updatedAt: now,
    version: 0,
    phase: "intake",
    brief: "",
    media: [],
    timeline: emptyTimeline(),
    output: defaultOutput(),
    chat: [],
    interview: { answers: [], done: false },
    plans: [],
    renders: [],
    editLog: [],
  };
  ensureDir(projectDir(id));
  await saveProject(p);
  return p;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const dir = ensureDir(abs("projects"));
  const ids = await fsp.readdir(dir).catch(() => []);
  const out: ProjectSummary[] = [];
  for (const id of ids) {
    const p = await readJson<Project>(path.join(dir, id, "project.json"));
    if (!p) continue;
    out.push({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      phase: p.phase,
      thumb: p.media.find((m) => m.thumb)?.thumb,
      mediaCount: p.media.length,
      renderCount: p.renders.filter((r) => r.status === "done").length,
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string) {
  await fsp.rm(projectDir(id), { recursive: true, force: true });
}

// ---- music library ----
const libraryFile = () => abs("library/library.json");
export async function loadLibrary(): Promise<LibraryTrack[]> {
  return (await readJson<LibraryTrack[]>(libraryFile())) ?? [];
}
export async function updateLibrary<T>(fn: (l: LibraryTrack[]) => T | Promise<T>): Promise<T> {
  return withLock("library", async () => {
    const l = await loadLibrary();
    const r = await fn(l);
    await writeJsonAtomic(libraryFile(), l);
    return r;
  });
}

export async function dirSize(dir: string): Promise<number> {
  let total = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else total += (await fsp.stat(p).catch(() => ({ size: 0 }))).size;
  }
  return total;
}
