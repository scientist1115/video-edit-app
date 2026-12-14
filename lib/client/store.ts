"use client";
// Central client store (external store + useSyncExternalStore).
// - holds the open project, jobs, uploads and chat streaming state
// - every editor change goes through edit(): undo/redo history, autosave to
//   the server (debounced) and an IndexedDB snapshot for crash recovery
import { useSyncExternalStore } from "react";
import type { Project, Job, ChatMessage, LibraryTrack, ProjectSummary, Timeline, OutputSettings } from "../types";
import { api, streamChat } from "./api";
import { idbGet, idbSet } from "./idb";
import { Upload, type UploadProgress } from "./uploader";
import { applyCommands } from "../engine";
import type { EditCommand } from "../schema";

export type Selection = { type: "clip" | "caption" | "music" | "sfx"; id: string } | null;
export type SaveState = "saved" | "dirty" | "saving" | "offline" | "error";

interface EditorSnapshot { timeline: Timeline; output: OutputSettings; label: string }

export interface StudioState {
  projects: ProjectSummary[];
  projectId: string | null;
  project: Project | null;
  jobs: Job[];
  loading: boolean;
  saveState: SaveState;
  lastSavedAt: number;
  selection: Selection;
  uploads: UploadProgress[];
  streaming: ChatMessage[]; // in-flight assistant messages
  chatBusy: boolean;
  library: LibraryTrack[];
  system: Awaited<ReturnType<typeof api.system>> | null;
  canUndo: boolean;
  canRedo: boolean;
  toast: { id: number; text: string; tone?: "info" | "error" } | null;
  recovered: boolean;
  previewPreset: string | null; // hover preview in preset library
  motionPreview: Partial<import("../types").CaptionAnimation> | null;
}

const initial: StudioState = {
  projects: [], projectId: null, project: null, jobs: [], loading: false, saveState: "saved", lastSavedAt: 0,
  selection: null, uploads: [], streaming: [], chatBusy: false, library: [], system: null, canUndo: false, canRedo: false,
  toast: null, recovered: false, previewPreset: null, motionPreview: null,
};

class Studio {
  state: StudioState = initial;
  private listeners = new Set<() => void>();
  private past: EditorSnapshot[] = [];
  private future: EditorSnapshot[] = [];
  private lastMergeKey = "";
  private lastMergeAt = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private uploadsMap = new Map<string, Upload>();
  private analysisNotified = new Set<string>();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private set(patch: Partial<StudioState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  toast(text: string, tone: "info" | "error" = "info") {
    const id = Date.now();
    this.set({ toast: { id, text, tone } });
    setTimeout(() => { if (this.state.toast?.id === id) this.set({ toast: null }); }, 4200);
  }

  // ---------- boot / projects ----------
  async boot() {
    api.system().then((system) => this.set({ system })).catch(() => {});
    await this.refreshProjects();
    this.refreshLibrary();
    const pid = new URLSearchParams(location.search).get("p");
    if (pid) await this.open(pid);
    window.addEventListener("beforeunload", () => { if (this.state.saveState === "dirty") void this.flushSave(); });
    window.addEventListener("online", () => { if (this.state.saveState === "offline") this.scheduleSave(0); });
  }

  async refreshProjects() {
    try { this.set({ projects: (await api.projects()).projects }); } catch { /* offline */ }
  }
  async refreshLibrary() {
    try { this.set({ library: (await api.library()).tracks }); } catch { /* offline */ }
  }

  async newProject() {
    await this.flushSave();
    const { project } = await api.createProject();
    await this.refreshProjects();
    await this.open(project.id);
    return project;
  }

  async open(id: string | null) {
    await this.flushSave();
    this.past = []; this.future = [];
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (!id) {
      history.replaceState(null, "", location.pathname);
      this.set({ projectId: null, project: null, jobs: [], selection: null, canUndo: false, canRedo: false, streaming: [] });
      return;
    }
    this.set({ loading: true, projectId: id, selection: null, streaming: [] });
    try {
      const { project, jobs } = await api.project(id);
      // crash recovery: an unsynced local snapshot newer than the server copy wins
      const snap = await idbGet<{ timeline: Timeline; output: OutputSettings; savedAt: number; synced: boolean }>("snapshots", id);
      let recovered = false;
      if (snap && !snap.synced && snap.savedAt > project.updatedAt) {
        project.timeline = snap.timeline;
        project.output = snap.output;
        recovered = true;
      }
      history.replaceState(null, "", `?p=${id}`);
      this.set({ project, jobs, loading: false, saveState: recovered ? "dirty" : "saved", recovered, canUndo: false, canRedo: false });
      if (recovered) { this.toast("저장되지 않았던 마지막 편집 상태를 복구했어요."); this.scheduleSave(200); }
      this.poll();
    } catch (e) {
      this.set({ loading: false, project: null, projectId: null });
      this.toast(`프로젝트를 열 수 없어요: ${(e as Error).message}`, "error");
    }
  }

  async deleteProject(id: string) {
    await api.deleteProject(id);
    if (this.state.projectId === id) await this.open(null);
    await this.refreshProjects();
  }

  // ---------- server sync / polling ----------
  private poll(delay = 1500) {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => void this.pollOnce(), delay);
  }

  private async pollOnce() {
    const id = this.state.projectId;
    if (!id) return;
    const active = this.state.jobs.some((j) => !["done", "failed", "canceled"].includes(j.status)) || this.state.project?.media.some((m) => m.status === "processing");
    try {
      if (active || this.state.chatBusy) {
        const { project, jobs } = await api.project(id);
        if (this.state.projectId !== id) return;
        this.mergeServerProject(project);
        this.set({ jobs });
        this.maybeNotifyAnalysis();
      }
    } catch { /* transient */ }
    this.poll(active ? 1500 : 5000);
  }

  /** Server-side fields always come from the server; editor fields only when we have no unsaved local edits. */
  mergeServerProject(server: Project, fromAI = false) {
    const cur = this.state.project;
    if (!cur || cur.id !== server.id) return;
    const localDirty = this.state.saveState === "dirty" || this.state.saveState === "saving";
    const timelineChanged = JSON.stringify(server.timeline) !== JSON.stringify(cur.timeline) || JSON.stringify(server.output) !== JSON.stringify(cur.output);
    if (fromAI && timelineChanged) {
      this.pushHistory("AI 편집");
    }
    const next: Project = { ...server };
    if (localDirty && !fromAI) { next.timeline = cur.timeline; next.output = cur.output; next.name = cur.name; }
    this.set({ project: next, canUndo: this.past.length > 0 });
  }

  private maybeNotifyAnalysis() {
    const p = this.state.project;
    if (!p || p.phase !== "analyzing") return;
    const pending = p.media.some((m) => m.kind !== "audio" && m.status === "processing");
    if (!pending && !this.analysisNotified.has(p.id) && !this.state.chatBusy) {
      this.analysisNotified.add(p.id);
      void this.sendChat({ action: "analysis_ready" });
    }
  }

  // ---------- editing ----------
  private pushHistory(label: string) {
    const p = this.state.project!;
    this.past.push({ timeline: structuredClone(p.timeline), output: structuredClone(p.output), label });
    if (this.past.length > 200) this.past.shift();
    this.future = [];
  }

  /** Apply an editor change. mergeKey groups rapid changes (slider drags) into one undo step. */
  edit(label: string, fn: (p: Project) => void, mergeKey?: string) {
    const p = this.state.project;
    if (!p) return;
    const now = Date.now();
    if (!(mergeKey && mergeKey === this.lastMergeKey && now - this.lastMergeAt < 800)) this.pushHistory(label);
    this.lastMergeKey = mergeKey ?? "";
    this.lastMergeAt = now;
    const next = structuredClone(p);
    fn(next);
    this.set({ project: next, saveState: "dirty", canUndo: true, canRedo: false });
    void this.snapshotLocal(next, false);
    this.scheduleSave();
  }

  /** Run validated edit commands through the same engine the AI uses. */
  command(label: string, cmds: EditCommand[]) {
    let res: ReturnType<typeof applyCommands> | null = null;
    this.edit(label, (p) => { res = applyCommands(p, cmds); });
    const r = res as ReturnType<typeof applyCommands> | null;
    if (r?.errors.length) this.toast(r.errors.map((e) => e.error).join(", "), "error");
    return r;
  }

  undo() {
    const p = this.state.project;
    const prev = this.past.pop();
    if (!p || !prev) return;
    this.future.push({ timeline: p.timeline, output: p.output, label: prev.label });
    this.set({ project: { ...p, timeline: prev.timeline, output: prev.output }, saveState: "dirty", canUndo: this.past.length > 0, canRedo: true });
    this.toast(`실행 취소: ${prev.label}`);
    this.scheduleSave();
  }
  redo() {
    const p = this.state.project;
    const nx = this.future.pop();
    if (!p || !nx) return;
    this.past.push({ timeline: p.timeline, output: p.output, label: nx.label });
    this.set({ project: { ...p, timeline: nx.timeline, output: nx.output }, saveState: "dirty", canUndo: true, canRedo: this.future.length > 0 });
    this.scheduleSave();
  }

  rename(name: string) {
    const p = this.state.project;
    if (!p) return;
    this.set({ project: { ...p, name } });
    void api.saveProject(p.id, { name }).then(() => this.refreshProjects());
  }

  private async snapshotLocal(p: Project, synced: boolean) {
    await idbSet("snapshots", p.id, { timeline: p.timeline, output: p.output, savedAt: Date.now(), synced });
  }

  private scheduleSave(ms = 800) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flushSave(), ms);
  }

  async flushSave() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const p = this.state.project;
    if (!p || (this.state.saveState !== "dirty" && this.state.saveState !== "offline" && this.state.saveState !== "error")) return;
    this.set({ saveState: "saving" });
    try {
      const r = await api.saveProject(p.id, { timeline: p.timeline, output: p.output });
      const cur = this.state.project;
      if (cur && cur.id === p.id) this.set({ project: { ...cur, output: r.output, version: r.version, updatedAt: r.updatedAt } });
      // if more edits happened during the request, stay dirty
      const changed = this.state.project?.timeline !== p.timeline;
      this.set({ saveState: changed ? "dirty" : "saved", lastSavedAt: Date.now() });
      if (changed) this.scheduleSave();
      else void this.snapshotLocal(this.state.project!, true);
    } catch {
      this.set({ saveState: navigator.onLine ? "error" : "offline" });
      this.scheduleSave(5000);
    }
  }

  select(sel: Selection) {
    this.set({ selection: sel });
  }
  setPreviewPreset(id: string | null) {
    if (this.state.previewPreset !== id) this.set({ previewPreset: id });
  }
  setMotionPreview(m: StudioState["motionPreview"]) {
    this.set({ motionPreview: m });
  }

  // ---------- uploads ----------
  async ensureProject() {
    if (this.state.project) return this.state.project;
    return this.newProject();
  }

  async upload(files: File[], target: "project" | "library" = "project", rightsConfirmed = false): Promise<UploadProgress[]> {
    const project = target === "project" ? await this.ensureProject() : null;
    // Drop obvious copies before uploading: same byte size and same type as a file
    // already picked in this batch or already uploading/uploaded here.
    const seen = new Set(this.state.uploads.filter((u) => u.state !== "error" && u.state !== "canceled").map((u) => `${u.size}|${u.file.type}`));
    const unique: File[] = [];
    const dupes: string[] = [];
    for (const f of files) {
      const k = `${f.size}|${f.type}`;
      if (seen.has(k)) { dupes.push(f.name); continue; }
      seen.add(k);
      unique.push(f);
    }
    if (dupes.length) this.toast(`같은 파일 ${dupes.length}개는 중복이라 제외했어요: ${dupes.slice(0, 3).join(", ")}${dupes.length > 3 ? " 외" : ""}`);
    files = unique;
    const ups = files.map((f) => new Upload(f, { target, projectId: project?.id, rightsConfirmed }));
    for (const u of ups) {
      this.uploadsMap.set(u.progress.key, u);
      u.on((pr) => this.set({ uploads: this.state.uploads.map((x) => (x.key === pr.key ? pr : x)) }));
    }
    this.set({ uploads: [...this.state.uploads, ...ups.map((u) => u.progress)] });
    // two files at a time
    const results: UploadProgress[] = [];
    let i = 0;
    const worker = async () => { while (i < ups.length) { const u = ups[i++]; results.push(await u.start()); } };
    await Promise.all([worker(), worker()]);
    if (target === "library") this.refreshLibrary();
    else if (project) {
      const { project: fresh, jobs } = await api.project(project.id);
      this.mergeServerProject(fresh);
      this.set({ jobs });
      this.poll(500);
    }
    const serverDupes = results.filter((r) => r.duplicate);
    if (serverDupes.length) this.toast(`이미 올린 파일과 같은 ${serverDupes.length}개는 다시 분석하지 않고 기존 파일을 써요.`);
    const failed = results.filter((r) => r.state === "error");
    if (failed.length) this.toast(`업로드 실패: ${failed.map((f) => `${f.name} (${f.error})`).join(", ")}`, "error");
    return results;
  }

  cancelUpload(key: string) {
    this.uploadsMap.get(key)?.cancel();
    this.removeUpload(key);
  }
  removeUpload(key: string) {
    this.uploadsMap.delete(key);
    this.set({ uploads: this.state.uploads.filter((u) => u.key !== key) });
  }
  retryUpload(key: string) {
    const u = this.uploadsMap.get(key);
    if (u) void u.start();
  }

  // ---------- chat ----------
  async sendChat(input: { text?: string; attachments?: string[]; action?: string }) {
    const project = await this.ensureProject();
    if (this.state.chatBusy && !input.action) { this.toast("AI가 이전 요청을 처리 중이에요. 잠시만 기다려 주세요."); return; }
    await this.flushSave();
    this.set({ chatBusy: true, streaming: [] });
    const optimistic: ChatMessage | null = input.text || input.attachments?.length ? { id: `local-${Date.now()}`, role: "user", createdAt: Date.now(), text: input.text ?? "", attachments: (input.attachments ?? []).map((id) => { const m = this.state.project?.media.find((x) => x.id === id); return { mediaId: id, name: m?.name ?? id, kind: m?.kind ?? "video" }; }) } : null;
    if (optimistic) this.set({ streaming: [optimistic] });
    try {
      await streamChat(project.id, input, (e) => {
        if (e.type === "message") {
          const m = e.message as ChatMessage & { data?: { discard?: boolean } };
          const discard = (m.data as { discard?: boolean } | undefined)?.discard;
          const cur = this.state.project;
          if (m.role === "user" && optimistic) this.set({ streaming: this.state.streaming.filter((x) => x.id !== optimistic.id) });
          if (discard) { this.set({ streaming: this.state.streaming.filter((x) => x.id !== m.id) }); if (cur) this.set({ project: { ...cur, chat: cur.chat.filter((x) => x.id !== m.id) } }); return; }
          if (!m.text && m.role === "assistant" && m.kind !== "progress") { this.set({ streaming: [...this.state.streaming.filter((x) => x.id !== m.id), m] }); return; }
          this.set({ streaming: this.state.streaming.filter((x) => x.id !== m.id) });
          if (cur) {
            const i = cur.chat.findIndex((x) => x.id === m.id);
            const chat = i >= 0 ? cur.chat.map((x) => (x.id === m.id ? m : x)) : [...cur.chat, m];
            this.set({ project: { ...cur, chat } });
          }
        } else if (e.type === "delta") {
          this.set({ streaming: this.state.streaming.map((x) => (x.id === e.id ? { ...x, text: x.text + String(e.text) } : x)) });
        } else if (e.type === "project") {
          this.mergeServerProject(e.project as Project, true);
        } else if (e.type === "error") {
          this.toast(String(e.error), "error");
        }
      });
    } catch (e) {
      this.toast(`AI 응답을 받지 못했어요: ${(e as Error).message}`, "error");
    } finally {
      this.set({ chatBusy: false, streaming: [] });
      try {
        const { project: fresh, jobs } = await api.project(project.id);
        this.mergeServerProject(fresh, true);
        this.set({ jobs });
      } catch { /* ignore */ }
      void this.refreshProjects();
      this.poll(800);
    }
  }

  // ---------- jobs ----------
  async refreshJobs() {
    const id = this.state.projectId;
    if (!id) return;
    const { project, jobs } = await api.project(id);
    this.mergeServerProject(project);
    this.set({ jobs });
    this.poll(800);
  }
  async cancelJob(id: string) { await api.cancelJob(id); await this.refreshJobs(); }
  async retryJob(id: string) { await api.retryJob(id); await this.refreshJobs(); }
}

export const studio = new Studio();

export function useStudio<T>(sel: (s: StudioState) => T): T {
  return useSyncExternalStore(studio.subscribe, () => sel(studio.state), () => sel(initial));
}

// ---------- transport (playhead) — separate store to avoid app-wide rerenders ----------
class Transport {
  time = 0;
  playing = false;
  private l = new Set<() => void>();
  subscribe = (f: () => void) => { this.l.add(f); return () => this.l.delete(f); };
  emit() { this.l.forEach((f) => f()); }
  seek(t: number) { this.time = Math.max(0, t); this.emit(); }
  setPlaying(p: boolean) { this.playing = p; this.emit(); }
}
export const transport = new Transport();
export function useTransport() {
  return useSyncExternalStore(transport.subscribe, () => transport.time, () => 0);
}
export function usePlaying() {
  return useSyncExternalStore(transport.subscribe, () => transport.playing, () => false);
}
