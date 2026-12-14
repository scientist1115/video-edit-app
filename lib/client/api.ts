import type { Project, Job, ProjectSummary, LibraryTrack } from "../types";

async function j<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error || `HTTP ${res.status}`), { status: res.status, data });
  return data as T;
}

export const fileUrl = (rel?: string) => (rel ? `/api/files/${rel.split("/").map(encodeURIComponent).join("/")}` : "");

export const api = {
  system: () => fetch("/api/system").then(j<{ ffmpeg: { ok: boolean; libass: boolean; version: string; error?: string }; ai: { openrouterKey: boolean; stt: boolean }; storage: string }>),
  projects: () => fetch("/api/projects").then(j<{ projects: ProjectSummary[] }>),
  createProject: (name?: string) => fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).then(j<{ project: Project }>),
  project: (id: string) => fetch(`/api/projects/${id}`, { cache: "no-store" }).then(j<{ project: Project; jobs: Job[] }>),
  saveProject: (id: string, body: Partial<Pick<Project, "timeline" | "output" | "name">>) =>
    fetch(`/api/projects/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: JSON.stringify(body).length < 60000 }).then(j<{ version: number; updatedAt: number; output: Project["output"] }>),
  deleteProject: (id: string) => fetch(`/api/projects/${id}`, { method: "DELETE" }).then(j),
  render: (id: string, output?: Partial<Project["output"]>) => fetch(`/api/projects/${id}/render`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ output }) }).then(j<{ render: Project["renders"][0]; job: Job }>),
  storage: (id: string) => fetch(`/api/projects/${id}/storage`).then(j<StorageInfo>),
  clearCache: (id: string) => fetch(`/api/projects/${id}/storage`, { method: "DELETE" }).then(j),
  linkTrack: (id: string, trackId: string) => fetch(`/api/projects/${id}/media`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackId }) }).then(j<{ media: Project["media"][0] }>),
  deleteMedia: (id: string, mediaId: string) => fetch(`/api/projects/${id}/media?mediaId=${mediaId}`, { method: "DELETE" }).then(j),
  jobs: (projectId?: string) => fetch(`/api/jobs${projectId ? `?projectId=${projectId}` : ""}`).then(j<{ jobs: Job[] }>),
  cancelJob: (id: string) => fetch(`/api/jobs/${id}`, { method: "DELETE" }).then(j<{ job: Job }>),
  retryJob: (id: string) => fetch(`/api/jobs/${id}`, { method: "POST" }).then(j<{ job: Job }>),
  library: () => fetch("/api/library").then(j<{ tracks: LibraryTrack[] }>),
  updateTrack: (id: string, body: { favorite?: boolean }) => fetch(`/api/library/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(j),
  deleteTrack: (id: string) => fetch(`/api/library/${id}`, { method: "DELETE" }).then(j),
  models: (refresh = false) => fetch(`/api/models${refresh ? "?refresh=1" : ""}`).then(j<ModelsInfo>),
  saveModelSettings: (body: { roles?: Record<string, string[]>; allowPaid?: boolean }) => fetch("/api/models", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(j),
  sfxExists: (id: string) => fetch(`/api/sfx/${id}`).then(j<{ exists: boolean }>),
  putSfx: (id: string, wav: Blob) => fetch(`/api/sfx/${id}`, { method: "PUT", body: wav }).then(j),
};

export interface StorageInfo {
  media: { id: string; name: string; kind: string; original: string; originalSize: number; proxy?: string; proxySize: number; library: boolean; status: string }[];
  renders: (Project["renders"][0] & { fileSize: number })[];
  cacheSize: number;
  totalSize: number;
  dataSize: number;
}

export interface ModelsInfo {
  lastError?: { at: number; reason: string; hint: string; raw: string } | null;
  hasKey: boolean;
  error?: string;
  fetchedAt: number;
  settings: { roles: Record<string, string[]>; allowPaid: boolean };
  roles: { role: string; label: string; pinned: string[]; candidates: string[] }[];
  usage: Record<string, { perMinute: number; today: number; coolingUntil: number }>;
  models: { id: string; name: string; context: number; input: string[]; free: boolean; structured: boolean }[];
}

/** POST and read a server-sent-event stream. */
export async function streamChat(projectId: string, body: unknown, onEvent: (e: { type: string; [k: string]: unknown }) => void, signal?: AbortSignal) {
  const res = await fetch(`/api/projects/${projectId}/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) throw new Error(`chat HTTP ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      try { onEvent(JSON.parse(line.slice(5))); } catch { /* ignore malformed */ }
    }
  }
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
