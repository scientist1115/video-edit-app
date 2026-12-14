// AI orchestrator. The AI never edits files itself: it understands the request,
// asks adaptive questions, writes a plan of structured edit commands, and the
// independent engines (edit engine, renderer) execute them after validation.
//
//   request → intent → media analysis → adaptive questions → plan → approval
//   → validated commands → edit engine → review → (render) → saved in project
import type { Project, ChatMessage, EditPlan, MediaAsset, LibraryTrack } from "../types";
import { uid } from "../id";
import { updateProject, loadProject, loadLibrary, withLock } from "./storage";
import { chat, extractJson, AIUnavailableError, hasApiKey, lastAIError, type Role } from "./openrouter";
import { validateCommands, PlanSchema, InterviewReplySchema, CommandSchemaDoc, type EditCommand } from "../schema";
import { applyCommands, describeTimeline, applyOutputSize, duplicateMediaIds } from "../engine";
import { CATEGORIES, PRESETS } from "../presets";
import { ANIMATIONS } from "../animations";
import { COLOR_PRESETS } from "../color";
import { SFX } from "../sfxCatalog";
import { nextRuleQuestion, rulePlan, intentFromProject, parseIntent, presetFor } from "./rules";
import { timelineDuration, layoutVideo } from "../timeline";
import { fmtTime } from "../timeline";

export type ChatEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "delta"; id: string; text: string }
  | { type: "project"; project: Project }
  | { type: "error"; error: string }
  | { type: "done" };

export interface ChatInput {
  text?: string;
  attachments?: string[]; // media ids
  action?: "analysis_ready" | "approve_plan" | "revise_plan" | "skip_questions" | "retry";
}

type Emit = (e: ChatEvent) => void;

const MIN_QUESTIONS = 3;
const MAX_QUESTIONS = 9;

const SYSTEM = `당신은 'AI Creative Studio'의 영상 편집 디렉터입니다. 사용자의 영상과 요청을 이해하고, 편집 전에 필요한 것을 묻고, 구조화된 편집 계획을 세웁니다.
- 한국어로, 짧고 명확하게, 친근한 존댓말로 말합니다.
- 분석 데이터에 없는 사실(인물 이름, 대사 등)을 지어내지 않습니다. 모르면 모른다고 말합니다.
- 실제 편집은 편집 엔진이 수행합니다. 당신은 계획과 명령을 만듭니다.`;

function msg(role: ChatMessage["role"], text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: uid("m"), role, createdAt: Date.now(), text, kind: "text", ...extra };
}

async function push(pid: string, m: ChatMessage, emit: Emit) {
  await updateProject(pid, (p) => { p.chat.push(m); });
  emit({ type: "message", message: m });
}
async function replaceMsg(pid: string, m: ChatMessage, emit: Emit) {
  await updateProject(pid, (p) => {
    const i = p.chat.findIndex((x) => x.id === m.id);
    if (i >= 0) p.chat[i] = m; else p.chat.push(m);
  });
  emit({ type: "message", message: m });
}

/** Stream an AI reply into a chat message; returns null if AI is unavailable. */
async function say(pid: string, emit: Emit, role: Role, prompt: string, extra: Partial<ChatMessage> = {}, maxTokens = 700): Promise<ChatMessage | null> {
  if (!hasApiKey()) return null;
  const m = msg("assistant", "", { ...extra, source: "ai" });
  emit({ type: "message", message: m });
  try {
    const r = await chat({
      role, maxTokens, temperature: 0.6,
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }],
      onDelta: (d) => emit({ type: "delta", id: m.id, text: d }),
    });
    m.text = r.text.trim();
    m.model = r.model;
    await push(pid, m, emit);
    return m;
  } catch (e) {
    emit({ type: "message", message: { ...m, text: "", kind: "text", data: { discard: true } } });
    if (!(e instanceof AIUnavailableError)) console.error("[say]", e);
    return null;
  }
}

async function aiJson<T>(role: Role, prompt: string, maxTokens = 1500): Promise<{ data: T; model: string } | null> {
  if (!hasApiKey()) return null;
  try {
    const r = await chat({ role, json: true, maxTokens, temperature: 0.3, messages: [{ role: "system", content: SYSTEM + "\n반드시 JSON 하나만 출력합니다." }, { role: "user", content: prompt }] });
    return { data: extractJson<T>(r.text), model: r.model };
  } catch (e) {
    if (!(e instanceof AIUnavailableError)) console.error("[aiJson]", e);
    return null;
  }
}

// ---------------------------------------------------------------------------

function mediaContext(p: Project, budget = 9000): string {
  const out: string[] = [];
  const dups = duplicateMediaIds(p);
  if (dups.size) out.push(`(중복 파일 ${dups.size}개는 목록에서 제외했습니다. 제외된 미디어 id는 사용하지 마세요: ${[...dups].join(", ")})`);
  for (const m of p.media) {
    if (dups.has(m.id)) continue;
    const mm = m.meta;
    out.push(`■ 미디어 id=${m.id} "${m.name}" 종류=${m.kind} 길이=${mm?.duration?.toFixed(1) ?? "?"}초 ${mm?.width ?? "-"}x${mm?.height ?? "-"} ${mm?.fps ?? "-"}fps 오디오=${mm?.hasAudio ? "있음" : "없음"}`);
    const a = m.analysis;
    if (!a) continue;
    if (a.mood) out.push(`  전체 분위기(이미지 분석): ${a.mood}`);
    a.scenes.forEach((s, i) => out.push(`  장면[${i}] ${s.start.toFixed(1)}-${s.end.toFixed(1)}초${s.description ? `: ${s.description}` : ""}${s.mood ? ` / ${s.mood}` : ""}${s.highlight !== undefined ? ` / 강조도 ${s.highlight}` : ""}${s.captionArea ? ` / 자막위치 ${s.captionArea}` : ""}`));
    if (a.transcript.length) {
      out.push(`  음성 전사:`);
      a.transcript.forEach((t) => out.push(`    ${t.start.toFixed(1)}-${t.end.toFixed(1)}: ${t.text}`));
    } else out.push(`  음성 전사: ${a.transcriptStatus}${a.transcriptNote ? ` (${a.transcriptNote})` : ""}`);
    if (a.silences.length) out.push(`  무음 구간: ${a.silences.map((s) => `${s.start.toFixed(1)}-${s.end.toFixed(1)}`).join(", ")}`);
    if (a.peaks.length) out.push(`  소리가 커지는 순간: ${a.peaks.join(", ")}초`);
  }
  let s = out.join("\n");
  if (s.length > budget) s = s.slice(0, budget) + "\n…(생략)";
  return s;
}

function interviewContext(p: Project) {
  return p.interview.answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join("\n") || "(아직 없음)";
}

function catalogContext() {
  const presets = CATEGORIES.map((c) => `${c.label}: ${PRESETS.filter((p) => p.category === c.key).map((p) => `${p.id}(${p.name})`).join(", ")}`).join("\n");
  const anims = ANIMATIONS.map((a) => `${a.id}[${a.group}]`).join(", ");
  const colors = COLOR_PRESETS.map((c) => `${c.id}(${c.name})`).join(", ");
  const sfx = SFX.map((s) => `${s.id}(${s.name})`).join(", ");
  return `자막 프리셋 id 목록:\n${presets}\n애니메이션 id: ${anims}\n컬러 프리셋 id: ${colors}\n효과음 id: ${sfx}`;
}

async function libraryContext() {
  const lib = await loadLibrary();
  if (!lib.length) return "음악 라이브러리: 비어 있음";
  return "음악 라이브러리:\n" + lib.filter((t) => t.status === "ready").map((t) => `  trackId=${t.id} "${t.name}" ${t.duration.toFixed(0)}초 에너지=${t.features?.energy ?? "?"} 템포≈${t.features?.tempo ?? "?"}BPM 다이내믹=${t.features?.dynamics ?? "?"}dB${t.favorite ? " ★" : ""}`).join("\n");
}

function analysisCard(p: Project) {
  return p.media.filter((m) => m.kind !== "audio" || !m.libraryId).map((m) => ({
    mediaId: m.id,
    name: m.name,
    kind: m.kind,
    thumb: m.thumb,
    meta: m.meta,
    scenes: m.analysis?.scenes.length ?? 0,
    sceneThumbs: m.analysis?.scenes.slice(0, 8).map((s) => ({ thumb: s.thumb, start: s.start, description: s.description })) ?? [],
    transcriptStatus: m.analysis?.transcriptStatus,
    transcriptNote: m.analysis?.transcriptNote,
    transcriptPreview: m.analysis?.transcript.slice(0, 4).map((t) => t.text).join(" ") ?? "",
    visionStatus: m.analysis?.visionStatus,
    visionNote: m.analysis?.visionNote,
    silences: m.analysis?.silences.length ?? 0,
    silenceTotal: m.analysis?.silences.reduce((s, x) => s + x.end - x.start, 0) ?? 0,
    peaks: m.analysis?.peaks ?? [],
    mood: m.analysis?.mood,
  }));
}

// ---------------------------------------------------------------------------

export async function handleChat(pid: string, input: ChatInput, emit: Emit) {
  return withLock(`chat:${pid}`, async () => {
    libCache = await loadLibrary();
    let p = (await loadProject(pid))!;
    if (!p) throw new Error("project not found");

    if (input.text?.trim() || input.attachments?.length) {
      const atts = (input.attachments ?? []).map((id) => p.media.find((m) => m.id === id)).filter((m): m is MediaAsset => !!m).map((m) => ({ mediaId: m.id, name: m.name, kind: m.kind }));
      await push(pid, msg("user", input.text?.trim() ?? "", { attachments: atts }), emit);
      if (!p.brief && input.text?.trim()) {
        const brief = input.text.trim();
        await updateProject(pid, (x) => { x.brief = brief; });
        await nameProject(pid, brief);
      }
      p = (await loadProject(pid))!;
    }

    const videosPending = p.media.some((m) => m.kind !== "audio" && (m.status === "processing" || m.status === "uploading"));
    const hasVideo = p.media.some((m) => m.kind === "video" || m.kind === "image");

    switch (p.phase) {
      case "intake":
      case "analyzing": {
        if (!hasVideo) {
          const r = p.brief ? await say(pid, emit, "intent", `사용자가 영상 편집을 요청했지만 아직 영상을 첨부하지 않았습니다.\n요청: "${p.brief}"\n요청을 이해했다는 것을 한두 문장으로 요약하고, 편집할 영상 파일을 첨부해 달라고 안내하세요. (+ 버튼, 드래그 앤 드롭, 폴더 가져오기 가능)`) : null;
          if (!r) await push(pid, msg("assistant", p.brief ? "요청 내용을 확인했어요. 편집할 영상을 첨부해 주세요. 입력창의 + 버튼이나 드래그 앤 드롭으로 영상, 이미지, 오디오를 함께 올릴 수 있어요." : "편집할 영상을 첨부하고 원하는 결과를 말씀해 주세요.", { source: "rules" }), emit);
          break;
        }
        if (videosPending) {
          if (p.phase !== "analyzing") {
            await updateProject(pid, (x) => { x.phase = "analyzing"; });
            await push(pid, msg("assistant", "영상을 받았어요. 메타데이터, 장면 구성, 음성, 소리 크기를 분석하고 있어요. 분석이 끝나면 결과를 설명드리고 몇 가지 여쭤볼게요.", { source: "rules" }), emit);
          }
          break;
        }
        if (!p.brief && !input.text?.trim() && input.action !== "analysis_ready") break;
        await presentAnalysis(pid, emit);
        await askNext(pid, emit);
        break;
      }
      case "interview": {
        if (input.action === "skip_questions") {
          await updateProject(pid, (x) => { x.interview.done = true; x.interview.pendingQuestion = undefined; });
        } else if (input.text?.trim()) {
          await updateProject(pid, (x) => {
            const q = x.interview.pendingQuestion;
            x.interview.answers.push({ question: q?.question ?? "추가 요청", answer: input.text!.trim(), key: q?.key });
            x.interview.pendingQuestion = undefined;
          });
        } else if (input.action === "analysis_ready") break;
        await askNext(pid, emit);
        break;
      }
      case "plan_review": {
        if (input.action === "approve_plan") {
          await executePlan(pid, emit);
        } else if (input.text?.trim() || input.action === "revise_plan") {
          await updateProject(pid, (x) => {
            const plan = x.plans[x.plans.length - 1];
            if (plan) plan.status = "rejected";
            if (input.text?.trim()) x.interview.answers.push({ question: "계획 수정 요청", answer: input.text!.trim(), key: "revision" });
          });
          await makePlan(pid, emit, input.text?.trim());
        }
        break;
      }
      case "editing":
      case "ready": {
        if (input.action === "retry") { await executePlan(pid, emit); break; }
        if (input.text?.trim()) await handleRevision(pid, input.text.trim(), emit);
        break;
      }
    }
    emit({ type: "project", project: (await loadProject(pid))! });
  });
}

async function nameProject(pid: string, brief: string) {
  const r = await aiJson<{ name?: string }>("intent", `다음 영상 편집 요청에 어울리는 짧은 프로젝트 이름(15자 이내, 한국어)을 {"name":"..."} 로 답하세요.\n요청: ${brief}`, 100);
  const name = r?.data.name?.trim().slice(0, 30) || brief.replace(/\s+/g, " ").slice(0, 24) + (brief.length > 24 ? "…" : "");
  await updateProject(pid, (p) => { if (p.name === "새 프로젝트") p.name = name; });
}

async function presentAnalysis(pid: string, emit: Emit) {
  const p = (await loadProject(pid))!;
  const card = msg("assistant", "영상 분석 결과", { kind: "analysis", data: analysisCard(p), source: "rules" });
  await push(pid, card, emit);
  // seed interview with what the request already tells us
  const intent = intentFromProject(p);
  const ai = await say(pid, emit, "intent", `사용자의 편집 요청과 영상 분석 결과입니다.\n요청: "${p.brief || "(요청 없음)"}"\n\n${mediaContext(p, 7000)}\n\n분석 결과를 사용자에게 4~6문장으로 설명하세요: 길이·비율·화면 구성, 장면 흐름과 핵심 내용, 분위기, 음성/소리 특징, 불필요해 보이는 구간(무음 등), 강조하면 좋을 장면(시간 포함), 자막을 두기 좋은 위치. 그리고 요청에서 이해한 의도를 한 문장으로 정리하세요. 질문은 하지 마세요.`, {}, 900);
  if (!ai) {
    const lines = p.media.filter((m) => m.kind !== "audio").map((m) => {
      const a = m.analysis;
      const sil = a?.silences.reduce((s, x) => s + x.end - x.start, 0) ?? 0;
      return `• ${m.name}: ${fmtTime(m.meta?.duration ?? 0, false)}, ${m.meta?.width}×${m.meta?.height}, ${m.meta?.fps ?? "-"}fps. 장면 ${a?.scenes.length ?? 0}개${sil > 0.5 ? `, 무음 약 ${sil.toFixed(1)}초` : ""}${a?.peaks.length ? `, 소리가 커지는 순간 ${a.peaks.slice(0, 4).map((t) => `${t}초`).join(", ")}` : ""}.`;
    });
    const notes = p.media.flatMap((m) => [m.analysis?.transcriptNote, m.analysis?.visionNote]).filter(Boolean);
    await push(pid, msg("assistant", `분석을 마쳤어요.\n${lines.join("\n")}${notes.length ? `\n\n참고: ${[...new Set(notes)].join(" ")}` : ""}\n\n요청에서 파악한 방향: ${describeIntent(intent)}`, { source: "rules" }), emit);
  }
  await updateProject(pid, (x) => { x.phase = "interview"; });
}

function describeIntent(i: ReturnType<typeof parseIntent>) {
  const parts = [i.platform, i.aspect, i.targetDuration ? `${i.targetDuration}초` : "", i.pace === "fast" ? "빠른 템포" : i.pace === "slow" ? "여유 있는 템포" : "", i.captionStyle ? `${i.captionStyle} 자막` : "", i.music ? "배경음악" : "", i.sfx ? "효과음" : "", i.hookFirst ? "강렬한 오프닝" : ""].filter(Boolean);
  return parts.length ? parts.join(", ") : "아직 구체적인 방향이 없어요";
}

async function askNext(pid: string, emit: Emit) {
  const p = (await loadProject(pid))!;
  const n = p.interview.answers.filter((a) => a.key !== "revision").length;
  let next: { question: string; key?: string; options?: string[] } | null = null;
  let source: "ai" | "rules" = "rules";
  let model: string | undefined;
  let done = p.interview.done || n >= MAX_QUESTIONS;

  if (!done) {
    const r = await aiJson<unknown>("interview", `편집 전 사전 협의 단계입니다. 사용자의 원래 요청, 영상 분석, 지금까지의 문답을 보고 다음에 물어볼 질문 하나를 정하세요.
원래 요청: "${p.brief}"
${mediaContext(p, 4000)}
지금까지 문답 (${n}개):
${interviewContext(p)}

규칙:
- 이미 답이 나온 내용(요청이나 이전 답변에 포함된 것)은 다시 묻지 않습니다.
- 사용 목적/플랫폼, 길이, 분위기, 편집 속도, 강조 장면, 삭제하면 안 되는 부분, 자막 스타일, 자막 애니메이션 정도, 배경음악, 효과음, 색감, 전환 효과, 해상도 중 이 영상에 의미 있는 것만 고릅니다.
- 이전 답변을 바탕으로 구체적으로 묻습니다 (예: 분석된 장면 시간을 언급).
- ${n < MIN_QUESTIONS ? `아직 ${MIN_QUESTIONS}개 미만이므로 done=false로 질문하세요.` : "편집 계획을 세우기에 충분하면 done=true."}
JSON: {"done":boolean,"question":"질문","key":"짧은 영문 키","options":["빠른 답변 선택지 2~4개"]}`, 500);
    if (r) {
      const parsed = InterviewReplySchema.safeParse(r.data);
      if (parsed.success) {
        source = "ai"; model = r.model;
        if (parsed.data.done && n >= MIN_QUESTIONS) done = true;
        else if (parsed.data.question) next = { question: parsed.data.question, key: parsed.data.key, options: parsed.data.options };
      }
    }
    if (!done && !next) {
      const rq = nextRuleQuestion(p);
      if (rq) { next = rq; source = "rules"; }
      else if (n >= 1 || !p.brief) done = true;
      else next = { question: "원하시는 결과를 조금 더 자세히 말씀해 주시겠어요? (용도, 길이, 분위기 등)", key: "detail", options: [] };
    }
  }

  if (done || !next) {
    await updateProject(pid, (x) => { x.interview.done = true; x.interview.pendingQuestion = undefined; });
    await makePlan(pid, emit);
    return;
  }
  await updateProject(pid, (x) => { x.interview.pendingQuestion = next!; x.phase = "interview"; });
  await push(pid, msg("assistant", next.question, { kind: "question", options: next.options, source, model, data: { index: n + 1, canSkip: n >= MIN_QUESTIONS } }), emit);
}

async function makePlan(pid: string, emit: Emit, revision?: string) {
  const p = (await loadProject(pid))!;
  const working = msg("assistant", revision ? "요청하신 내용을 반영해 계획을 다시 세우고 있어요…" : "답변을 바탕으로 편집 계획을 세우고 있어요…", { kind: "progress", data: { steps: [], state: "running" }, source: "rules" });
  await push(pid, working, emit);
  const lib = await loadLibrary();
  let plan: EditPlan | null = null;
  const notes: string[] = [];

  const prompt = `영상 편집 계획을 JSON으로 작성하세요.
원래 요청: "${p.brief}"
사전 문답:
${interviewContext(p)}
${revision ? `\n가장 최근 수정 요청: "${revision}"\n` : ""}
${mediaContext(p, 9000)}
${await libraryContext()}

${catalogContext()}
${CommandSchemaDoc}

작성 규칙:
- commands는 처음부터 타임라인을 만드는 순서로: set_output → clear → add_clip들(원본 시간 in/out, 무음·지루한 구간 제외, 요청한 길이에 맞게) → set_color → 자막(add_caption 또는 음성 전사가 있으면 auto_captions) → add_music(라이브러리에 있을 때만, trackId 사용) → add_sfx/set_auto_sfx.
- 클립 시간은 반드시 해당 미디어 길이 안에서. 타임라인 시간 = 클립을 순서대로 이어 붙인 시간.
- 자막 문장은 분석된 음성/장면 내용을 근거로 쓰고, 없는 대사를 지어내지 마세요. 장면 설명형 자막은 괜찮습니다.
- 강조 단어는 emphasis 배열로 지정합니다.
- 자막은 반드시 넣습니다(사용자가 자막을 원하지 않은 경우 제외). 음성 전사가 없으면 장면 설명을 근거로 장소·상황·감정을 짧게 담은 장면 자막(예능/여행 브이로그 톤)을 클립마다 또는 2~3개 클립마다 하나씩 넣습니다. 한 자막은 2~4초.
- 효과음(add_sfx)은 꼭 필요한 순간에만: 영상 1분당 최대 2~3개, 서로 15초 이상 간격, 같은 효과음 연속 사용 금지, volume 0.3~0.5. 모든 컷 전환마다 넣지 마세요.
- 긴 영상은 클립 하나를 3~8초로 잡고 add_clip은 최대 80개까지만 씁니다.
JSON 형식: {"title":"계획 제목","summary":"2~3문장 요약","targetDuration":초,"format":"9:16|16:9|1:1|4:5|source","steps":["사용자에게 보여줄 단계 설명", ...],"commands":[...]}`;

  const r = await aiJson<unknown>("planner", prompt, 8000);
  if (r) {
    const parsed = PlanSchema.safeParse(r.data);
    if (parsed.success) {
      let { valid, rejected } = validateCommands(parsed.data.commands);
      if (rejected.length) {
        // one repair round with the validation errors
        const fix = await aiJson<{ commands: unknown[] }>("commands", `다음 편집 명령 중 스키마 검증에 실패한 것이 있습니다. 실패한 명령만 고쳐서 {"commands":[...]} 로 돌려주세요.\n${CommandSchemaDoc}\n실패 목록:\n${rejected.map((x) => `${JSON.stringify(x.command)} → ${x.error}`).join("\n")}`, 1500);
        if (fix) {
          const second = validateCommands(fix.data);
          valid = [...valid, ...second.valid];
          rejected = second.rejected;
        }
        if (rejected.length) notes.push(`검증에 실패한 명령 ${rejected.length}개는 제외했어요.`);
      }
      // dry run on a copy to catch reference errors before showing the plan
      const dry = structuredClone(p);
      const res = applyCmds(dry, valid);
      if (res.errors.length) notes.push(`실행할 수 없는 명령 ${res.errors.length}개: ${res.errors.slice(0, 3).map((e) => e.error).join(", ")}`);
      if (dry.timeline.video.length) {
        plan = { id: uid("plan"), createdAt: Date.now(), title: parsed.data.title, summary: parsed.data.summary, targetDuration: parsed.data.targetDuration, format: parsed.data.format, steps: parsed.data.steps, commands: valid, status: "proposed", source: "ai", model: r.model };
      } else notes.push("AI 계획에 유효한 영상 클립이 없어 규칙 기반 계획으로 대체했어요.");
    } else notes.push("AI 계획 형식이 올바르지 않아 규칙 기반 계획으로 대체했어요.");
  }
  if (!plan) {
    const rp = rulePlan(p, lib);
    plan = { id: uid("plan"), createdAt: Date.now(), ...rp, commands: rp.commands, status: "proposed", source: "rules" };
    if (!hasApiKey()) notes.push("AI 연결(OPENROUTER_API_KEY)이 없어 규칙 기반으로 계획했어요.");
    else if (!r) notes.push("AI 모델이 응답하지 않아(사용량 제한 등) 규칙 기반으로 계획했어요.");
  }
  const dry = structuredClone(p);
  applyCmds(dry, validateCommands(plan.commands).valid);
  const stats = { clips: dry.timeline.video.length, captions: dry.timeline.captions.length, music: dry.timeline.music.length, sfx: dry.timeline.sfx.length, duration: timelineDuration(dry.timeline) };
  await updateProject(pid, (x) => { x.plans.push(plan!); x.phase = "plan_review"; x.chat = x.chat.filter((m) => m.id !== working.id); });
  emit({ type: "message", message: { ...working, data: { discard: true } } });
  await push(pid, msg("assistant", plan.summary, { kind: "plan", data: { planId: plan.id, title: plan.title, steps: plan.steps, format: plan.format, targetDuration: plan.targetDuration, stats, notes, commandCount: plan.commands.length }, source: plan.source, model: plan.model }), emit);
}

async function executePlan(pid: string, emit: Emit) {
  const p0 = (await loadProject(pid))!;
  const plan = [...p0.plans].reverse().find((x) => x.status === "proposed" || x.status === "approved");
  if (!plan) { await push(pid, msg("assistant", "승인할 계획이 없어요.", { source: "rules" }), emit); return; }
  const { valid, rejected } = validateCommands(plan.commands);
  await updateProject(pid, (x) => { const pl = x.plans.find((y) => y.id === plan.id); if (pl) pl.status = "approved"; x.phase = "editing"; });
  const prog = msg("assistant", "편집을 시작합니다", { kind: "progress", data: { steps: [] as { label: string; state: string }[], state: "running" }, source: "rules" });
  await push(pid, prog, emit);
  const steps: { label: string; state: string }[] = [];
  if (rejected.length) steps.push({ label: `스키마 검증 실패로 제외된 명령 ${rejected.length}개`, state: "warn" });

  // apply in small groups so the user sees real step-by-step progress; save after each group
  const groups: EditCommand[][] = [];
  for (const c of valid) {
    const last = groups[groups.length - 1];
    if (last && last[0].op === c.op && c.op !== "set_output" && c.op !== "clear") last.push(c); else groups.push([c]);
  }
  for (const g of groups) {
    const { result } = await updateProject(pid, (x) => applyCmds(x, g));
    for (const a of result.applied.length > 4 ? [{ op: g[0].op, summary: `${opLabel(g[0].op)} ${result.applied.length}건 적용` }] : result.applied) steps.push({ label: a.summary, state: "done" });
    for (const e of result.errors) steps.push({ label: e.error, state: "error" });
    prog.data = { steps: [...steps], state: "running" };
    await replaceMsg(pid, { ...prog }, emit);
    emit({ type: "project", project: (await loadProject(pid))! });
  }
  // a plan without captions (no speech transcript, or the model skipped them) still gets captions
  const capStep = await ensureCaptions(pid);
  if (capStep) {
    steps.push(capStep);
    prog.data = { steps: [...steps], state: "running" };
    await replaceMsg(pid, { ...prog }, emit);
    emit({ type: "project", project: (await loadProject(pid))! });
  }
  await updateProject(pid, (x) => {
    applyOutputSize(x);
    x.editLog.push({ at: Date.now(), summary: plan.title, commands: valid.length, source: plan.source });
    const pl = x.plans.find((y) => y.id === plan.id); if (pl) pl.status = "applied";
  });
  prog.data = { steps, state: "done" };
  prog.text = "편집 완료";
  await replaceMsg(pid, { ...prog }, emit);
  await review(pid, emit);
  await updateProject(pid, (x) => { x.phase = "ready"; });
}

function opLabel(op: string) {
  return ({ add_clip: "영상 구간 배치", add_caption: "자막 추가", add_sfx: "효과음 삽입", add_music: "배경음악 배치", update_caption: "자막 수정" } as Record<string, string>)[op] ?? op;
}

async function review(pid: string, emit: Emit) {
  const p = (await loadProject(pid))!;
  const total = timelineDuration(p.timeline);
  const issues: string[] = [];
  const intent = intentFromProject(p);
  if (intent.targetDuration && Math.abs(total - intent.targetDuration) > Math.max(3, intent.targetDuration * 0.25)) issues.push(`결과 길이 ${total.toFixed(1)}초가 목표 ${intent.targetDuration}초와 차이가 있어요.`);
  const caps = [...p.timeline.captions].sort((a, b) => a.start - b.start);
  let overlaps = 0;
  for (let i = 1; i < caps.length; i++) if (caps[i].start < caps[i - 1].end - 0.05 && Math.abs(caps[i].box.y - caps[i - 1].box.y) < 0.12) overlaps++;
  if (overlaps) issues.push(`같은 위치에서 겹치는 자막 ${overlaps}쌍이 있어요.`);
  const shortCaps = caps.filter((c) => c.end - c.start < 0.6).length;
  if (shortCaps) issues.push(`0.6초보다 짧아 읽기 어려운 자막 ${shortCaps}개가 있어요.`);

  const ai = await aiJson<{ ok?: boolean; comments?: string[] }>("review", `편집 결과를 검수하세요. 요청과 문답에 비추어 빠진 것, 어색한 것을 최대 4개 지적하고 좋은 점이 있으면 한 줄로 말하세요.\n요청: "${p.brief}"\n문답:\n${interviewContext(p)}\n현재 타임라인:\n${describeTimeline(p).slice(0, 6000)}\nJSON: {"ok":boolean,"comments":["..."]}`, 700);
  const comments = ai?.data.comments?.filter((c) => typeof c === "string").slice(0, 4) ?? [];
  const text = `편집을 마쳤어요. 총 ${total.toFixed(1)}초, 클립 ${p.timeline.video.length}개, 자막 ${p.timeline.captions.length}개, 음악 ${p.timeline.music.length}개, 효과음 ${p.timeline.sfx.length}개입니다.\n가운데 미리보기와 타임라인에서 확인하고 직접 고치거나, 바꾸고 싶은 점을 말씀해 주세요. 마음에 들면 오른쪽 위 내보내기로 렌더링하면 돼요.`;
  await push(pid, msg("assistant", text, { kind: "review", data: { issues, comments }, source: ai ? "ai" : "rules", model: ai?.model }), emit);
}

async function handleRevision(pid: string, request: string, emit: Emit) {
  const p = (await loadProject(pid))!;
  const r = await aiJson<{ reply?: string; commands?: unknown[] }>("commands", `사용자가 현재 편집본에 수정 요청을 했습니다. 바뀌어야 하는 부분만 고치는 최소한의 편집 명령을 만드세요 (전체를 다시 만들지 마세요. clear는 꼭 필요할 때만).
요청: "${request}"
원래 요청: "${p.brief}"
현재 타임라인:
${describeTimeline(p).slice(0, 7000)}
${mediaContext(p, 5000)}
${await libraryContext()}
${catalogContext()}
${CommandSchemaDoc}
JSON: {"reply":"무엇을 바꾸는지 사용자에게 한두 문장","commands":[...]}`, 2500);
  if (!r) {
    const fallback = ruleRevision(p, request, await loadLibrary());
    if (fallback.commands.length) {
      const { result } = await updateProject(pid, (x) => applyCmds(x, fallback.commands));
      await push(pid, msg("assistant", `${fallback.reply}\n${[...result.applied.map((a) => `• ${a.summary}`), ...result.errors.map((e) => `• 실패: ${e.error}`)].join("\n")}`, { source: "rules" }), emit);
    } else if (/(음악|bgm|배경음|노래)/i.test(request) && /(넣|추가|깔|붙|골라|입혀)/.test(request)) {
      await push(pid, msg("assistant", "넣을 음악이 아직 없어요. 오른쪽 음악·효과음 탭의 음악 라이브러리에서 음악 파일이나 폴더를 가져온 뒤 다시 말씀해 주세요. 가져온 곡 중 분위기에 맞는 곡을 골라 영상 길이에 맞춰 깔아 드릴게요.", { source: "rules" }), emit);
    } else if (!p.timeline.captions.length && /자막/.test(request) && !/(만들|추가|넣)/.test(request)) {
      await push(pid, msg("assistant", "아직 타임라인에 자막이 없어서 바꿀 자막이 없어요. 자막 탭에서 자막을 추가하거나 \"자막 만들어줘\"처럼 요청해 주세요.", { source: "rules" }), emit);
    } else {
      await push(pid, msg("assistant", aiFailText(), { source: "rules", kind: "error" }), emit);
    }
    return;
  }
  const { valid, rejected } = validateCommands(r.data.commands ?? []);
  const { result } = await updateProject(pid, (x) => {
    const res = applyCmds(x, valid);
    x.editLog.push({ at: Date.now(), summary: request, commands: valid.length, source: "ai" });
    return res;
  });
  const lines = result.applied.map((a) => `• ${a.summary}`);
  const errs = [...result.errors.map((e) => e.error), ...rejected.map((e) => `검증 실패: ${e.error}`)];
  await push(pid, msg("assistant", `${r.data.reply ?? "요청을 반영했어요."}\n${lines.join("\n")}${errs.length ? `\n\n적용하지 못한 부분: ${errs.slice(0, 4).join(", ")}` : ""}`, { source: "ai", model: r.model, data: { changed: result.applied.length } }), emit);
}

/** A few unambiguous requests work without an LLM. */
function ruleRevision(p: Project, req: string, library: LibraryTrack[] = []): { reply: string; commands: EditCommand[] } {
  const t = req.replace(/\s+/g, "");
  const cmds: EditCommand[] = [];
  // "음악 넣어줘 / 깔아줘 / 추가해줘": pick from the user's own library (or an attached audio file)
  if (/(음악|bgm|배경음|노래)/i.test(t) && /(넣|추가|깔|붙|골라|입혀)/.test(t) && !/(빼|삭제|없애)/.test(t)) {
    const total = timelineDuration(p.timeline);
    const intent = intentFromProject(p);
    const want = intent.mood === "잔잔한" || intent.pace === "slow" ? 0.3 : intent.mood === "신나는" || intent.pace === "fast" ? 0.8 : 0.55;
    const tracks = library.filter((x) => x.status === "ready" && x.duration > 5)
      .sort((a, b) => Math.abs((a.features?.energy ?? 0.5) - want) - Math.abs((b.features?.energy ?? 0.5) - want));
    const ownAudio = p.media.filter((m) => m.kind === "audio" && m.status === "ready" && (m.meta?.duration ?? 0) > 5);
    const vol = p.media.some((m) => m.analysis?.transcript.length) ? 0.2 : 0.35;
    if (total > 0 && (tracks.length || ownAudio.length)) {
      p.timeline.music.forEach((m) => cmds.push({ op: "remove_audio", clip: m.id }));
      // chain tracks until the whole video is covered
      const pool: { trackId?: string; mediaId?: string; dur: number }[] = [...tracks.map((x) => ({ trackId: x.id, dur: x.duration })), ...ownAudio.map((m) => ({ mediaId: m.id, dur: m.meta!.duration }))];
      let at = 0, k = 0;
      while (at < total - 1 && k < 20) {
        const src = pool[k % pool.length];
        const end = Math.min(total, at + src.dur);
        cmds.push({ op: "add_music", ...(src.trackId ? { trackId: src.trackId } : { mediaId: src.mediaId! }), start: Math.round(at * 100) / 100, end: Math.round(end * 100) / 100, offset: 0, volume: vol, fadeIn: at === 0 ? 1 : 0.5, fadeOut: end >= total - 0.01 ? 2 : 0.5 });
        at = end; k++;
      }
    }
  }
  if (/(음악|bgm|배경음).*(빼|삭제|없애)/i.test(t)) p.timeline.music.forEach((m) => cmds.push({ op: "remove_audio", clip: m.id }));
  if (/효과음.*(끄|빼|없애)/.test(t)) cmds.push({ op: "set_auto_sfx", enabled: false });
  if (/효과음.*(켜|넣)/.test(t)) cmds.push({ op: "set_auto_sfx", enabled: true });
  const color = parseIntent(req).color;
  if (color && /색|톤|보정/.test(t)) cmds.push({ op: "set_color", target: "all", preset: color });
  if (/자막.*(크게|키워)/.test(t)) p.timeline.captions.forEach((c, i) => cmds.push({ op: "update_caption", caption: i, sizeScale: Math.min(2.5, c.sizeScale * 1.2) }));
  if (/자막.*(작게|줄여)/.test(t)) p.timeline.captions.forEach((c, i) => cmds.push({ op: "update_caption", caption: i, sizeScale: Math.max(0.4, c.sizeScale / 1.2) }));
  if (/자막.*위로/.test(t)) p.timeline.captions.forEach((_, i) => cmds.push({ op: "update_caption", caption: i, position: "top" }));
  if (/자막.*아래로/.test(t)) p.timeline.captions.forEach((_, i) => cmds.push({ op: "update_caption", caption: i, position: "bottom" }));
  return { reply: "규칙 기반으로 다음을 바꿨어요.", commands: cmds };
}


/** Fills an empty caption track after a plan runs: speech captions from the
 *  transcript when there is one, otherwise short scene captions written by the
 *  caption model from the analysed scene descriptions. Returns a progress label. */
async function ensureCaptions(pid: string): Promise<{ label: string; state: string } | null> {
  const p = (await loadProject(pid))!;
  const intent = intentFromProject(p);
  if (intent.captionStyle === "none" || p.timeline.captions.length || !p.timeline.video.length) return null;
  const answers = Object.fromEntries(p.interview.answers.map((a) => [a.key ?? "", a.answer]));
  const presetId = presetFor(intent.captionStyle ?? "variety", answers.motion ?? "");
  const vertical = p.output.height > p.output.width;
  const used = new Set(p.timeline.video.map((c) => c.mediaId));
  const media = p.media.filter((m) => used.has(m.id));

  if (media.some((m) => m.analysis?.transcript.length)) {
    const { result } = await updateProject(pid, (x) => applyCommands(x, [{ op: "auto_captions", presetId, maxChars: vertical ? 14 : 24 }]));
    if (result.applied.length && (await loadProject(pid))!.timeline.captions.length) return { label: "음성 전사로 자막 생성", state: "done" };
  }

  const placed = layoutVideo(p.timeline.video);
  const rows = placed.map((pl, i) => {
    const m = p.media.find((x) => x.id === pl.clip.mediaId);
    const scenes = (m?.analysis?.scenes ?? []).filter((s) => s.description && s.end > pl.clip.in && s.start < pl.clip.out);
    return { i, start: pl.start, end: pl.end, name: m?.name ?? "", desc: scenes.map((s) => `${s.description}${s.mood ? ` (${s.mood})` : ""}`).join(" / ") };
  });
  const described = rows.filter((r) => r.desc);
  if (!described.length) return { label: "음성 전사와 장면 분석 결과가 없어 자막을 자동으로 만들지 못했어요. 자막 탭에서 추가할 수 있어요.", state: "warn" };

  const r = await aiJson<{ captions?: { clip: number; text: string; emphasis?: string[] }[] }>("captions", `영상 편집 자막을 씁니다. 사용자 요청: "${p.brief}"
음성 전사가 없어서, 각 클립의 장면 설명만 보고 화면 위에 띄울 짧은 자막을 씁니다.
규칙:
- 요청한 톤(예: 예능, 여행 브이로그)에 맞게 장소·상황·감정을 짧게. 한 자막 ${vertical ? 16 : 26}자 이내.
- 장면 설명에 없는 사실(사람 이름, 대사, 숫자)은 지어내지 않습니다.
- 모든 클립에 넣지 말고, 흐름상 의미 있는 클립에 넣되 대략 2~3개 클립마다 하나 이상.
- 강조할 단어 0~2개를 emphasis에.
클립 목록:
${described.slice(0, 120).map((x) => `[${x.i}] ${x.start.toFixed(1)}-${x.end.toFixed(1)}초: ${x.desc}`).join("\n")}
JSON: {"captions":[{"clip":클립번호,"text":"자막","emphasis":["단어"]}]}`, 3000);
  if (!r?.data.captions?.length) return { label: hasApiKey() ? "장면 자막을 만들지 못했어요 (AI 응답 없음). 자막 탭에서 추가할 수 있어요." : "음성 전사가 없고 AI 연결이 없어 자막을 자동으로 만들지 못했어요.", state: "warn" };
  const cmds: EditCommand[] = [];
  for (const c of r.data.captions) {
    const pl = placed[Number(c.clip)];
    const text = String(c.text ?? "").trim().slice(0, 60);
    if (!pl || !text) continue;
    const start = Math.round((pl.start + 0.3) * 100) / 100;
    const end = Math.round(Math.min(pl.end - 0.05, start + Math.max(2, Math.min(3.5, text.length * 0.18 + 1))) * 100) / 100;
    if (end - start < 0.8) continue;
    cmds.push({ op: "add_caption", text, start, end, presetId, emphasis: (c.emphasis ?? []).filter((w) => text.includes(w)).slice(0, 2) });
  }
  const { valid } = validateCommands(cmds);
  const { result } = await updateProject(pid, (x) => applyCommands(x, valid));
  return { label: `장면 내용으로 자막 ${result.applied.length}개 생성 (음성 전사 없음)`, state: "done" };
}


function aiFailText() {
  if (!hasApiKey()) return "AI 연결(OPENROUTER_API_KEY)이 설정되지 않아 자유로운 수정 요청은 처리할 수 없어요. 타임라인과 오른쪽 패널에서 직접 수정할 수 있어요.";
  const e = lastAIError();
  if (e && Date.now() - e.at < 10 * 60_000) return `AI가 이 요청을 처리하지 못했어요. ${e.reason} ${e.hint}\n그동안은 타임라인과 오른쪽 패널에서 직접 수정할 수 있어요.`;
  return "AI 모델이 지금 응답하지 않아요. 잠시 후 다시 요청하거나, 타임라인과 오른쪽 패널에서 직접 수정할 수 있어요.";
}


/** Music-library tracks referenced by trackId must exist as project media before
 *  the (pure) engine can place them; link them first, then apply. */
let libCache: LibraryTrack[] = [];
function applyCmds(p: Project, cmds: EditCommand[]) {
  for (const c of cmds) {
    if (c.op !== "add_music" || !c.trackId || p.media.some((m) => m.libraryId === c.trackId)) continue;
    const t = libCache.find((x) => x.id === c.trackId && x.status === "ready");
    if (!t) continue;
    p.media.push({
      id: uid("m"), kind: "audio", name: t.name, size: t.size, mime: t.mime, createdAt: Date.now(),
      status: "ready", original: t.file, proxy: t.file, libraryId: t.id,
      meta: { duration: t.duration, hasAudio: true, hasVideo: false, audioCodec: t.format },
    });
  }
  return applyCommands(p, cmds);
}
