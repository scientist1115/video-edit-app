import type { Job, JobStatus } from "../types";
import { abs, readJson, writeJsonAtomic } from "./storage";
import { uid } from "../id";

// Persistent in-process background job queue.
// - state is written to storage/jobs.json on every change (survives restarts)
// - jobs that were running when the server died are re-queued on boot
// - each job can be canceled (AbortController kills ffmpeg) and retried
export interface JobContext {
  job: Job;
  signal: AbortSignal;
  update: (patch: Partial<Pick<Job, "status" | "progress" | "stage" | "result">>) => void;
  log: (msg: string, level?: "info" | "warn" | "error") => void;
}
export type JobHandler = (ctx: JobContext) => Promise<Record<string, unknown> | void>;

const TERMINAL: JobStatus[] = ["done", "failed", "canceled"];
const MAX_ATTEMPTS = 3;
const CONCURRENCY: Record<Job["type"], number> = { analyze: 2, render: 1, "music-analyze": 2 };

interface QueueState {
  jobs: Map<string, Job>;
  handlers: Map<string, JobHandler>;
  running: Map<string, AbortController>;
  loaded: Promise<void> | null;
  saveTimer: NodeJS.Timeout | null;
  listeners: Set<(job: Job) => void>;
}

const g = globalThis as unknown as { __acsQueue?: QueueState };
const Q: QueueState = (g.__acsQueue ??= {
  jobs: new Map(),
  handlers: new Map(),
  running: new Map(),
  loaded: null,
  saveTimer: null,
  listeners: new Set(),
});

const file = () => abs("jobs.json");

async function load() {
  if (!Q.loaded) {
    Q.loaded = (async () => {
      const saved = (await readJson<Job[]>(file())) ?? [];
      for (const j of saved) {
        if (!TERMINAL.includes(j.status)) {
          // interrupted by a restart: re-queue unless it has failed too often
          j.attempts = (j.attempts ?? 0);
          if (j.attempts >= MAX_ATTEMPTS) {
            j.status = "failed";
            j.error = "서버가 재시작되어 작업이 중단되었습니다 (재시도 한도 초과)";
          } else {
            j.status = "queued";
            j.stage = "서버 재시작 후 다시 대기 중";
            j.log.push({ at: Date.now(), msg: "server restarted; job re-queued", level: "warn" });
          }
        }
        Q.jobs.set(j.id, j);
      }
    })();
  }
  await Q.loaded;
}

function persist() {
  if (Q.saveTimer) return;
  Q.saveTimer = setTimeout(async () => {
    Q.saveTimer = null;
    // keep the file bounded: drop old finished jobs
    const all = [...Q.jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
    const keep = all.filter((j, i) => !TERMINAL.includes(j.status) || i < 400);
    await writeJsonAtomic(file(), keep).catch(() => {});
  }, 150);
}

function emit(job: Job) {
  persist();
  for (const l of Q.listeners) l(job);
}

export function onJobChange(fn: (job: Job) => void) {
  Q.listeners.add(fn);
  return () => Q.listeners.delete(fn);
}

export function registerHandler(type: Job["type"], h: JobHandler) {
  Q.handlers.set(type, h);
}

export async function enqueue(type: Job["type"], data: Partial<Job>): Promise<Job> {
  await load();
  const now = Date.now();
  const job: Job = {
    id: uid("job"),
    type,
    status: "queued",
    progress: 0,
    stage: "대기 중",
    createdAt: now,
    updatedAt: now,
    attempts: 0,
    log: [],
    ...data,
  };
  Q.jobs.set(job.id, job);
  emit(job);
  pump();
  return job;
}

export async function getJob(id: string) {
  await load();
  return Q.jobs.get(id) ?? null;
}

export async function listJobs(filter: (j: Job) => boolean = () => true) {
  await load();
  return [...Q.jobs.values()].filter(filter).sort((a, b) => b.createdAt - a.createdAt);
}

export async function cancelJob(id: string) {
  await load();
  const j = Q.jobs.get(id);
  if (!j || TERMINAL.includes(j.status)) return j;
  const ctrl = Q.running.get(id);
  j.status = "canceled";
  j.stage = "취소됨";
  j.updatedAt = Date.now();
  j.finishedAt = Date.now();
  j.log.push({ at: Date.now(), msg: "canceled by user", level: "warn" });
  ctrl?.abort();
  emit(j);
  return j;
}

export async function retryJob(id: string) {
  await load();
  const j = Q.jobs.get(id);
  if (!j || !["failed", "canceled"].includes(j.status)) return j;
  j.status = "queued";
  j.stage = "재시도 대기 중";
  j.error = undefined;
  j.progress = 0;
  j.attempts = 0;
  j.updatedAt = Date.now();
  j.log.push({ at: Date.now(), msg: "retry requested", level: "info" });
  emit(j);
  pump();
  return j;
}

function runningCount(type: Job["type"]) {
  return [...Q.running.keys()].filter((id) => Q.jobs.get(id)?.type === type).length;
}

export function pump() {
  void load().then(() => {
    const queued = [...Q.jobs.values()].filter((j) => j.status === "queued").sort((a, b) => a.createdAt - b.createdAt);
    for (const j of queued) {
      if (runningCount(j.type) >= CONCURRENCY[j.type]) continue;
      const h = Q.handlers.get(j.type);
      if (!h) continue;
      void run(j, h);
    }
  });
}

async function run(job: Job, handler: JobHandler) {
  const ctrl = new AbortController();
  Q.running.set(job.id, ctrl);
  job.attempts += 1;
  job.startedAt = Date.now();
  job.status = job.type === "render" ? "rendering" : "analyzing";
  job.updatedAt = Date.now();
  emit(job);
  const ctx: JobContext = {
    job,
    signal: ctrl.signal,
    update: (patch) => {
      if (job.status === "canceled") return;
      Object.assign(job, patch, { updatedAt: Date.now() });
      emit(job);
    },
    log: (msg, level = "info") => {
      job.log.push({ at: Date.now(), msg, level });
      if (job.log.length > 300) job.log.splice(0, job.log.length - 300);
      job.updatedAt = Date.now();
      emit(job);
    },
  };
  try {
    const result = await handler(ctx);
    if ((job.status as JobStatus) !== "canceled") {
      job.status = "done";
      job.progress = 1;
      job.stage = "완료";
      if (result) job.result = { ...(job.result ?? {}), ...result };
    }
  } catch (e) {
    const msg = (e as Error).message || String(e);
    if ((job.status as JobStatus) !== "canceled") {
      ctx.log(msg, "error");
      const transient = /ECONNRESET|ETIMEDOUT|EBUSY|429|rate/i.test(msg);
      if (transient && job.attempts < MAX_ATTEMPTS) {
        job.status = "queued";
        job.stage = `일시적 오류, 재시도 대기 (${job.attempts}/${MAX_ATTEMPTS})`;
      } else {
        job.status = "failed";
        job.error = msg;
        job.stage = "실패";
      }
    }
  } finally {
    Q.running.delete(job.id);
    job.finishedAt = Date.now();
    job.updatedAt = Date.now();
    emit(job);
    setTimeout(pump, job.status === "queued" ? 3000 : 0);
  }
}

export async function bootQueue() {
  await load();
  pump();
}
