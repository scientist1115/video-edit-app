// OpenRouter client: model registry, capability checks, role-based routing,
// streaming, retries, rate-limit cooldowns and automatic fallback.
// The API key only ever lives on the server (OPENROUTER_API_KEY).
import { abs, readJson, writeJsonAtomic } from "./storage";

export type Role =
  | "intent" // understand what the user wants
  | "interview" // adaptive follow-up questions
  | "planner" // edit plan
  | "vision" // describe key frames
  | "captions" // write caption lines
  | "styles" // pick caption presets / music
  | "commands" // turn requests into edit commands
  | "review" // check the result
  | "transcribe"; // speech to text (audio-capable models)

export const ROLE_LABELS: Record<Role, string> = {
  intent: "의도 분석",
  interview: "사전 질문",
  planner: "편집 계획",
  vision: "장면 분석 (이미지)",
  captions: "자막 문장",
  styles: "스타일·음악 추천",
  commands: "편집 명령 생성",
  review: "결과 검수",
  transcribe: "음성 전사 (오디오)",
};

const ROLE_NEEDS: Record<Role, "text" | "image" | "audio"> = {
  intent: "text", interview: "text", planner: "text", vision: "image", captions: "text", styles: "text", commands: "text", review: "text", transcribe: "audio",
};

// Family preferences per role (regex, earlier = better). Only used to ORDER
// the models that the live registry says are available & capable.
const ROLE_PREFS: Record<Role, RegExp[]> = {
  intent: [/qwen3|qwen-?2\.5-72b/i, /llama-3\.3-70b|llama-4/i, /gemini|gemma-3-27b/i, /mistral-small|mistral-nemo/i, /gpt-oss/i],
  interview: [/llama-3\.3-70b|llama-4/i, /qwen3/i, /gemma-3-27b|gemini/i, /mistral/i, /deepseek/i],
  planner: [/deepseek-(chat|v3|r1)|deepseek/i, /qwen3-(235b|coder|next)|qwen3/i, /gpt-oss-120b|gpt-oss/i, /llama-3\.3-70b|llama-4-maverick/i, /glm|kimi/i, /gemini/i],
  vision: [/gemini|gemma-3/i, /qwen.*vl|qwen2\.5-vl|qwen3-vl/i, /llama-4|llama-3\.2-.*vision/i, /mistral-small-3|pixtral/i, /nemotron.*vl/i],
  captions: [/qwen3/i, /llama-3\.3-70b|llama-4/i, /gemma-3-27b|gemini/i, /deepseek/i, /mistral/i],
  styles: [/qwen3/i, /llama-3\.3-70b|llama-4/i, /gemma-3|gemini/i, /mistral/i, /deepseek/i],
  commands: [/deepseek|qwen3-coder|qwen3/i, /gpt-oss/i, /llama-3\.3-70b|llama-4/i, /glm|kimi/i, /gemini/i, /mistral/i],
  review: [/deepseek|qwen3/i, /llama-3\.3-70b|llama-4/i, /gpt-oss/i, /gemma-3|gemini/i, /mistral/i],
  transcribe: [/gemini/i, /gpt-4o.*audio|voxtral/i],
};

export interface ModelInfo {
  id: string;
  name: string;
  context: number;
  input: string[];
  output: string[];
  free: boolean;
  maxOutput?: number;
  structured: boolean;
}

interface Settings {
  roles: Partial<Record<Role, string[]>>; // user-pinned model order per role
  allowPaid: boolean;
}

const base = () => (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
export const hasApiKey = () => !!process.env.OPENROUTER_API_KEY;

const g = globalThis as unknown as { __acsModels?: { at: number; models: ModelInfo[] }; __acsCooldown?: Map<string, number>; __acsUsage?: Map<string, { minute: number; count: number; day: string; dayCount: number }> };
const cooldown = (g.__acsCooldown ??= new Map());
const usage = (g.__acsUsage ??= new Map());

export async function getSettings(): Promise<Settings> {
  return (await readJson<Settings>(abs("settings.json"))) ?? { roles: {}, allowPaid: process.env.OPENROUTER_ALLOW_PAID === "1" };
}
export async function saveSettings(s: Settings) {
  await writeJsonAtomic(abs("settings.json"), s);
}

interface RawModel {
  id: string; name?: string; context_length?: number;
  architecture?: { input_modalities?: string[]; output_modalities?: string[]; modality?: string };
  pricing?: { prompt?: string; completion?: string; request?: string };
  top_provider?: { max_completion_tokens?: number | null; context_length?: number };
  supported_parameters?: string[];
}

export async function listModels(force = false): Promise<{ models: ModelInfo[]; error?: string; fetchedAt: number }> {
  const ttl = 60 * 60 * 1000;
  if (!force && g.__acsModels && Date.now() - g.__acsModels.at < ttl) return { models: g.__acsModels.models, fetchedAt: g.__acsModels.at };
  try {
    const res = await fetch(`${base()}/models`, { headers: authHeaders(), signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`models ${res.status}`);
    const j = (await res.json()) as { data: RawModel[] };
    const models: ModelInfo[] = j.data.map((m) => {
      const input = m.architecture?.input_modalities ?? (m.architecture?.modality?.split("->")[0].split("+") ?? ["text"]);
      const free = (m.pricing?.prompt === "0" && m.pricing?.completion === "0") || m.id.endsWith(":free");
      return {
        id: m.id,
        name: m.name ?? m.id,
        context: m.context_length ?? m.top_provider?.context_length ?? 8192,
        input,
        output: m.architecture?.output_modalities ?? ["text"],
        free,
        maxOutput: m.top_provider?.max_completion_tokens ?? undefined,
        structured: !!m.supported_parameters?.some((p) => p === "response_format" || p === "structured_outputs"),
      };
    });
    g.__acsModels = { at: Date.now(), models };
    await writeJsonAtomic(abs("models-cache.json"), { at: Date.now(), models }).catch(() => {});
    return { models, fetchedAt: Date.now() };
  } catch (e) {
    const cached = await readJson<{ at: number; models: ModelInfo[] }>(abs("models-cache.json"));
    if (cached) {
      g.__acsModels = cached;
      return { models: cached.models, error: `실시간 모델 목록을 가져오지 못해 저장된 목록을 사용합니다: ${(e as Error).message}`, fetchedAt: cached.at };
    }
    return { models: [], error: `모델 목록을 가져오지 못했습니다: ${(e as Error).message}`, fetchedAt: 0 };
  }
}

export function supports(m: ModelInfo, need: "text" | "image" | "audio") {
  return m.output.includes("text") && (need === "text" ? m.input.includes("text") : m.input.includes(need));
}

/** Ordered candidate models for a role (pinned first, then ranked by preference). */
export async function candidates(role: Role): Promise<ModelInfo[]> {
  const { models } = await listModels();
  const settings = await getSettings();
  const need = ROLE_NEEDS[role];
  const pool = models.filter((m) => supports(m, need) && (m.free || settings.allowPaid));
  const pinned = (settings.roles[role] ?? []).map((id) => models.find((m) => m.id === id)).filter((m): m is ModelInfo => !!m && supports(m, need));
  const prefs = ROLE_PREFS[role];
  const rank = (m: ModelInfo) => {
    const i = prefs.findIndex((r) => r.test(m.id));
    return (i < 0 ? prefs.length : i) * 1e6 - Math.min(m.context, 999_999) / 10;
  };
  const ranked = pool.filter((m) => !pinned.includes(m)).sort((a, b) => rank(a) - rank(b));
  const now = Date.now();
  return [...pinned, ...ranked].filter((m) => (cooldown.get(m.id) ?? 0) < now);
}

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.OPENROUTER_API_KEY) h.Authorization = `Bearer ${process.env.OPENROUTER_API_KEY}`;
  h["HTTP-Referer"] = process.env.OPENROUTER_APP_URL || "http://localhost:3000";
  h["X-Title"] = process.env.OPENROUTER_APP_NAME || "AI Creative Studio";
  return h;
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "input_audio"; input_audio: { data: string; format: string } };

export interface ChatMsg {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
}

export interface ChatOptions {
  role: Role;
  messages: ChatMsg[];
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  onDelta?: (text: string) => void; // enables streaming
  maxModels?: number;
}

export interface ChatResult {
  text: string;
  model: string;
  attempts: { model: string; error: string }[];
}

export class AIUnavailableError extends Error {
  attempts: { model: string; error: string }[];
  constructor(msg: string, attempts: { model: string; error: string }[] = []) {
    super(msg);
    this.attempts = attempts;
  }
}

function estimateTokens(msgs: ChatMsg[]) {
  let chars = 0;
  for (const m of msgs) chars += typeof m.content === "string" ? m.content.length : m.content.reduce((n, p) => n + (p.type === "text" ? p.text.length : 1500 * 4), 0);
  return Math.ceil(chars / 3);
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((r, j) => {
  const t = setTimeout(r, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); j(new Error("canceled")); }, { once: true });
});

function track(model: string) {
  const now = new Date();
  const minute = Math.floor(now.getTime() / 60000);
  const day = now.toISOString().slice(0, 10);
  const u = usage.get(model) ?? { minute, count: 0, day, dayCount: 0 };
  if (u.minute !== minute) { u.minute = minute; u.count = 0; }
  if (u.day !== day) { u.day = day; u.dayCount = 0; }
  u.count++; u.dayCount++;
  usage.set(model, u);
  // free-tier models allow ~20 requests/minute; pause this model before hitting it
  if (u.count >= 18) cooldown.set(model, (minute + 1) * 60000);
}

export function usageSnapshot() {
  return Object.fromEntries([...usage.entries()].map(([k, v]) => [k, { perMinute: v.count, today: v.dayCount, coolingUntil: cooldown.get(k) ?? 0 }]));
}

/** Chat completion with role routing, retries, streaming and fallback. */
export async function chat(opts: ChatOptions): Promise<ChatResult> {
  if (!hasApiKey()) throw new AIUnavailableError("OPENROUTER_API_KEY가 서버 환경변수에 설정되지 않았습니다.");
  const cands = await candidates(opts.role);
  if (!cands.length) throw new AIUnavailableError(`'${ROLE_LABELS[opts.role]}' 작업을 지원하는 사용 가능한 모델이 없습니다.`);
  const need = estimateTokens(opts.messages) + (opts.maxTokens ?? 1500);
  const usable = cands.filter((m) => m.context >= need).slice(0, opts.maxModels ?? 4);
  if (!usable.length) throw new AIUnavailableError(`요청이 너무 깁니다 (약 ${need} 토큰). 컨텍스트가 충분한 모델이 없습니다.`);
  const attempts: { model: string; error: string }[] = [];
  for (const m of usable) {
    for (let retry = 0; retry < 2; retry++) {
      try {
        track(m.id);
        const text = await callModel(m, opts);
        if (!text.trim()) throw new Error("빈 응답");
        if (opts.json) extractJson(text); // throws if no JSON → try next model
        return { text, model: m.id, attempts };
      } catch (e) {
        const err = e as Error & { status?: number; retryAfter?: number };
        if (opts.signal?.aborted) throw new Error("canceled");
        attempts.push({ model: m.id, error: err.message });
        if (err.status === 401 || err.status === 402 || /free-models-per-day/.test(err.message)) {
          noteAIError(err.message);
          throw new AIUnavailableError(err.message, attempts); // same for every model, no point trying others
        }
        if (err.status === 429) {
          const wait = Math.min(60, err.retryAfter ?? 20);
          cooldown.set(m.id, Date.now() + wait * 1000);
          break; // move to next model right away
        }
        if (err.status && err.status >= 500 && retry === 0) {
          await sleep(1200, opts.signal);
          continue;
        }
        break;
      }
    }
  }
  const err = new AIUnavailableError(`사용 가능한 모델이 모두 실패했습니다: ${attempts.map((a) => `${a.model} (${a.error})`).join(", ")}`, attempts);
  noteAIError(attempts.map((a) => a.error).join(" | "));
  throw err;
}

/** Last AI failure, translated into something the user can act on. */
export interface AIErrorInfo { at: number; reason: string; hint: string; raw: string }
const gErr = globalThis as unknown as { __acsLastAIError?: AIErrorInfo };
export function lastAIError(): AIErrorInfo | null { return gErr.__acsLastAIError ?? null; }
export function noteAIError(raw: string) {
  const r = raw.toLowerCase();
  let reason = "AI 모델 호출이 실패했어요.", hint = "잠시 후 다시 시도해 주세요.";
  if (/http 401|no auth|invalid.*key|user not found/.test(r)) { reason = "OpenRouter API 키가 올바르지 않아요."; hint = "Railway Variables의 OPENROUTER_API_KEY 값을 openrouter.ai/keys에서 새로 복사해 넣고 다시 배포하세요."; }
  else if (/http 402|insufficient|credits/.test(r)) { reason = "OpenRouter 크레딧이 부족해요."; hint = "유료 모델이 선택돼 있다면 AI 모델 탭에서 유료 모델 허용을 끄거나 크레딧을 충전하세요."; }
  else if (/free-models-per-day|per-day|daily/.test(r)) { reason = "무료 모델의 하루 사용량을 다 썼어요."; hint = "OpenRouter는 크레딧을 산 적 없는 계정의 무료 모델 사용을 하루 50회 정도로 제한해요. 크레딧을 10달러 이상 충전하면 하루 1000회로 늘어나요. 내일(UTC 기준) 다시 풀려요."; }
  else if (/http 429|rate.?limit/.test(r)) { reason = "무료 모델 사용량 제한(분당 요청 수)에 걸렸어요."; hint = "1~2분 뒤 다시 요청해 주세요."; }
  else if (/fetch failed|enotfound|econn|timeout|aborted/.test(r)) { reason = "서버에서 OpenRouter에 연결하지 못했어요."; hint = "잠시 후 다시 시도하고, 계속되면 배포 서버의 네트워크 상태를 확인해 주세요."; }
  gErr.__acsLastAIError = { at: Date.now(), reason, hint, raw: raw.slice(0, 500) };
}

async function callModel(m: ModelInfo, opts: ChatOptions): Promise<string> {
  const body: Record<string, unknown> = {
    model: m.id,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens: Math.min(opts.maxTokens ?? 1500, m.maxOutput ?? 8192),
    stream: !!opts.onDelta,
  };
  if (opts.json && m.structured) body.response_format = { type: "json_object" };
  const res = await fetch(`${base()}/chat/completions`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
    signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    const e = new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`) as Error & { status?: number; retryAfter?: number };
    e.status = res.status;
    const ra = Number(res.headers.get("retry-after"));
    if (ra) e.retryAfter = ra;
    throw e;
  }
  if (!opts.onDelta) {
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[]; error?: { message: string; code?: number } };
    if (j.error) { const e = new Error(j.error.message) as Error & { status?: number }; e.status = j.error.code; throw e; }
    return j.choices?.[0]?.message?.content ?? "";
  }
  // SSE streaming
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "", out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return out;
      try {
        const j = JSON.parse(data) as { choices?: { delta?: { content?: string } }[]; error?: { message: string; code?: number } };
        if (j.error) { const e = new Error(j.error.message) as Error & { status?: number }; e.status = j.error.code; throw e; }
        const d = j.choices?.[0]?.delta?.content;
        if (d) { out += d; opts.onDelta(d); }
      } catch (e) {
        if ((e as { status?: number }).status) throw e;
      }
    }
  }
  return out;
}

/** Pull the first JSON object/array out of a model reply. */
export function extractJson<T = unknown>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.search(/[[{]/);
  if (start < 0) throw new Error("JSON 없음");
  const open = cleaned[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(cleaned.slice(start, i + 1)) as T;
  }
  throw new Error("JSON 파싱 실패");
}

/** Dedicated speech-to-text endpoint (paid models such as openai/whisper-1). */
export async function transcribeSTT(audioB64: string, format: string, signal?: AbortSignal) {
  const model = process.env.OPENROUTER_STT_MODEL;
  if (!model || !hasApiKey()) return null;
  const res = await fetch(`${base()}/audio/transcriptions`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ model, input_audio: { data: audioB64, format }, response_format: "verbose_json", timestamp_granularities: ["segment"] }),
    signal,
  });
  if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { text: string; segments?: { start: number; end: number; text: string; speaker?: string }[] };
  return { model, text: j.text, segments: j.segments ?? [] };
}
