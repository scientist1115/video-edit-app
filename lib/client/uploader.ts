// Chunked, resumable uploader. Files are sliced (Blob.slice — no full read into
// memory), sent chunk by chunk with retries and exponential backoff. If the
// page reloads, re-selecting the same file resumes from the chunks the server
// already has (matched by a name/size/mtime fingerprint).
import { idbSet, idbDel } from "./idb";

export interface UploadProgress {
  key: string;
  file: File;
  name: string;
  size: number;
  loaded: number;
  state: "queued" | "uploading" | "completing" | "done" | "error" | "canceled";
  error?: string;
  resumed?: boolean;
  mediaId?: string;
  trackId?: string;
  duplicate?: boolean; // server found the same file already in the project
  skipped?: boolean; // dropped client-side as a copy of another selected file
}

interface Session { id: string; chunkSize: number; totalChunks: number; received: number[]; completed?: { mediaId?: string; trackId?: string; duplicate?: boolean } }

export const fingerprint = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Upload {
  progress: UploadProgress;
  private ctrl = new AbortController();
  private listeners = new Set<(p: UploadProgress) => void>();

  constructor(file: File, private target: { target: "project" | "library"; projectId?: string; rightsConfirmed?: boolean }) {
    this.progress = { key: `${fingerprint(file)}#${Math.random().toString(36).slice(2, 7)}`, file, name: file.name, size: file.size, loaded: 0, state: "queued" };
  }

  on(fn: (p: UploadProgress) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<UploadProgress>) {
    this.progress = { ...this.progress, ...patch };
    this.listeners.forEach((l) => l(this.progress));
  }

  cancel() {
    this.ctrl.abort();
    this.set({ state: "canceled" });
  }

  async start(): Promise<UploadProgress> {
    const f = this.progress.file;
    try {
      this.set({ state: "uploading" });
      const init = await fetch("/api/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...this.target, name: f.name, size: f.size, mime: f.type, fingerprint: fingerprint(f) }),
        signal: this.ctrl.signal,
      });
      const ij = await init.json();
      if (!init.ok) throw new Error(ij.error || "업로드를 시작하지 못했습니다");
      const s: Session = ij.session;
      await idbSet("uploads", fingerprint(f), { sessionId: s.id, at: Date.now() });
      if (s.completed) return this.finish(s);
      const have = new Set(s.received);
      if (have.size) this.set({ resumed: true });
      let loaded = [...have].reduce((n, i) => n + Math.min(s.chunkSize, f.size - i * s.chunkSize), 0);
      this.set({ loaded });
      const todo = Array.from({ length: s.totalChunks }, (_, i) => i).filter((i) => !have.has(i));
      // 2 chunks in flight
      let next = 0;
      const worker = async () => {
        while (next < todo.length) {
          const idx = todo[next++];
          const blob = f.slice(idx * s.chunkSize, Math.min(f.size, (idx + 1) * s.chunkSize));
          await this.putChunk(s.id, idx, blob, (delta) => { loaded += delta; this.set({ loaded }); });
        }
      };
      await Promise.all([worker(), worker()]);
      this.set({ state: "completing" });
      const done = await this.retry(async () => {
        const r = await fetch(`/api/uploads/${s.id}`, { method: "POST", signal: this.ctrl.signal });
        const j = await r.json();
        if (!r.ok) throw Object.assign(new Error(j.error), { fatal: r.status < 500 });
        return j.session as Session;
      });
      return this.finish(done);
    } catch (e) {
      if (this.ctrl.signal.aborted) { this.set({ state: "canceled" }); return this.progress; }
      this.set({ state: "error", error: (e as Error).message });
      return this.progress;
    }
  }

  private async finish(s: Session) {
    await idbDel("uploads", fingerprint(this.progress.file));
    this.set({ state: "done", loaded: this.progress.size, mediaId: s.completed?.mediaId, trackId: s.completed?.trackId, duplicate: !!s.completed?.duplicate });
    return this.progress;
  }

  private async putChunk(id: string, idx: number, blob: Blob, onDone: (n: number) => void) {
    await this.retry(async () => {
      const r = await fetch(`/api/uploads/${id}?index=${idx}`, { method: "PUT", body: blob, signal: this.ctrl.signal });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw Object.assign(new Error(j.error || `chunk ${idx} HTTP ${r.status}`), { fatal: r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 });
      }
    });
    onDone(blob.size);
  }

  private async retry<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
    let delay = 800;
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (this.ctrl.signal.aborted || (e as { fatal?: boolean }).fatal || i >= tries - 1) throw e;
        await sleep(delay);
        delay = Math.min(15000, delay * 2);
      }
    }
  }
}
