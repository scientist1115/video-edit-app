"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { studio, useStudio } from "@/lib/client/store";
import { fileUrl, fmtBytes } from "@/lib/client/api";
import type { ChatMessage, Project } from "@/lib/types";
import { fmtTime } from "@/lib/timeline";
import { IPlus, ISend, IX, IFolder, IFile, IMenu, IRefresh } from "./icons";

const ACCEPT = "video/*,audio/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.mp3,.wav,.m4a,.aac,.ogg,.flac";
const MEDIA_RE = /\.(mp4|mov|m4v|webm|mkv|avi|mts|3gp|mp3|wav|m4a|aac|ogg|oga|flac|opus|aiff?|jpe?g|png|webp|gif|heic)$/i;

const EXAMPLES = [
  "유튜브 쇼츠 스타일로 30초 편집해 줘. 처음엔 강렬한 장면, 예능 자막과 효과음도 넣어 줘",
  "여행 브이로그처럼 잔잔하게, 따뜻한 색감과 감성 자막으로",
  "강의 영상에서 무음 구간을 빼고 핵심 용어를 강조하는 자막을 달아 줘",
];

export default function Chat({ solo, onMenu }: { solo: boolean; onMenu: () => void }) {
  const project = useStudio((s) => s.project);
  const streaming = useStudio((s) => s.streaming);
  const busy = useStudio((s) => s.chatBusy);
  const system = useStudio((s) => s.system);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const messages = useMemo(() => [...(project?.chat ?? []), ...streaming.filter((s) => !(project?.chat ?? []).some((m) => m.id === s.id))], [project?.chat, streaming]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, streaming]);

  const empty = !project || (project.chat.length === 0 && streaming.length === 0);

  return (
    <section className={`chat ${solo ? "solo" : ""}`} aria-label="AI 채팅">
      <div className="chat-head">
        <button className="btn icon sm ghost" onClick={onMenu} aria-label="프로젝트 목록" style={{ display: solo ? undefined : undefined }}><IMenu /></button>
        <span className="grow" style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{project?.name ?? "새 영상 작업"}</span>
        {system && !system.ai.openrouterKey && <span className="badge warn" title="서버 환경변수 OPENROUTER_API_KEY를 설정하면 AI 기능이 켜집니다">AI 키 없음, 규칙 기반 동작</span>}
        {system && !system.ffmpeg.ok && <span className="badge err">FFmpeg 없음</span>}
      </div>
      {empty ? (
        <Welcome onPick={(t) => { setDraft(t); inputRef.current?.focus(); }} />
      ) : (
        <div ref={bodyRef} className="chat-body scroll" aria-live="polite">
          {messages.map((m, i) => <Message key={m.id} m={m} project={project!} last={i === messages.length - 1} onRevise={() => inputRef.current?.focus()} />)}
          {busy && !streaming.some((s) => s.role === "assistant") && <div className="msg"><span className="bubble-ai faint typing">생각하는 중</span></div>}
        </div>
      )}
      <Composer draft={draft} setDraft={setDraft} inputRef={inputRef} />
    </section>
  );
}

function Welcome({ onPick }: { onPick: (t: string) => void }) {
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <h1>어떤 영상을 만들까요?</h1>
        <p>영상을 올리고 원하는 결과를 말해 주세요. AI가 영상을 분석하고, 필요한 걸 물어본 뒤 편집 계획을 세워 실제로 편집합니다. 자막, 음악, 효과음, 색감까지 대화로 다듬을 수 있어요.</p>
        <div className="frame-guides" aria-hidden>
          <i style={{ width: 300, height: 120 }} />
          <i style={{ width: 68, height: 120 }} />
          <i style={{ width: 120, height: 120 }} />
          <span style={{ left: 14, bottom: 10 }}>16:9</span>
          <span style={{ right: 14, bottom: 10 }}>9:16, 1:1, 4:5</span>
        </div>
        <div className="examples">
          {EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => onPick(e)}>{e}</button>)}
        </div>
      </div>
    </div>
  );
}

function SourceTag({ m }: { m: ChatMessage }) {
  if (m.role !== "assistant") return null;
  if (m.source === "rules") return <span className="badge" title="AI 모델 없이 앱의 규칙 엔진이 만든 내용">규칙 기반</span>;
  if (m.model) return <span className="faint" title="응답한 모델">{m.model}</span>;
  return null;
}

function Message({ m, project, last, onRevise }: { m: ChatMessage; project: Project; last: boolean; onRevise: () => void }) {
  if (m.role === "user") {
    return (
      <div className="msg user">
        {m.attachments && m.attachments.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap", justifyContent: "flex-end" }}>
            {m.attachments.map((a) => { const media = project.media.find((x) => x.id === a.mediaId); return (
              <span key={a.mediaId} className="badge" style={{ height: 24 }}>{media?.thumb ? <img src={fileUrl(media.thumb)} alt="" style={{ width: 18, height: 18, objectFit: "cover", borderRadius: 4, marginRight: 6 }} /> : null}{a.name}</span>
            ); })}
          </div>
        )}
        {m.text && <div className="bubble-user">{m.text}</div>}
      </div>
    );
  }
  const typing = !m.text && m.kind !== "progress";
  return (
    <div className="msg">
      {m.kind === "analysis" ? <AnalysisCard data={m.data as AnalysisItem[]} /> :
       m.kind === "plan" ? <PlanCard m={m} project={project} onRevise={onRevise} /> :
       m.kind === "progress" ? <ProgressCard m={m} /> :
       m.kind === "question" ? <QuestionCard m={m} project={project} last={last} /> :
       m.kind === "review" ? <ReviewCard m={m} /> :
       <div className={`bubble-ai ${typing ? "typing faint" : ""} ${m.kind === "error" ? "" : ""}`}>{m.text || (typing ? "작성 중" : "")}</div>}
      <div className="msg-meta"><SourceTag m={m} /></div>
    </div>
  );
}

interface AnalysisItem {
  mediaId: string; name: string; kind: string; thumb?: string;
  meta?: { duration: number; width?: number; height?: number; fps?: number; hasAudio: boolean; videoCodec?: string };
  scenes: number; sceneThumbs: { thumb?: string; start: number; description?: string }[];
  transcriptStatus?: string; transcriptNote?: string; transcriptPreview: string;
  visionStatus?: string; visionNote?: string; silences: number; silenceTotal: number; peaks: number[]; mood?: string;
}

const STATUS: Record<string, string> = { done: "완료", unavailable: "사용 불가", failed: "실패", skipped: "건너뜀", pending: "대기" };

function AnalysisCard({ data }: { data: AnalysisItem[] }) {
  return (
    <div className="card">
      <div className="row"><strong className="grow">영상 분석 결과</strong></div>
      {data.map((d) => (
        <div key={d.mediaId} style={{ display: "grid", gap: 8 }}>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            <span style={{ fontWeight: 500, marginRight: 4 }}>{d.name}</span>
            {d.meta && <span className="badge num">{fmtTime(d.meta.duration)}</span>}
            {d.meta?.width && <span className="badge num">{d.meta.width}×{d.meta.height}</span>}
            {d.meta?.width && d.meta.height && <span className="badge">{ratioLabel(d.meta.width, d.meta.height)}</span>}
            {d.meta?.fps && <span className="badge num">{d.meta.fps}fps</span>}
            <span className="badge">장면 {d.scenes}개</span>
            {d.mood && <span className="badge">분위기 {d.mood}</span>}
          </div>
          {d.sceneThumbs.length > 0 && (
            <div className="row scroll" style={{ gap: 4, paddingBottom: 4 }}>
              {d.sceneThumbs.map((s, i) => (
                <figure key={i} style={{ margin: 0, flex: "0 0 auto", width: 74 }} title={s.description}>
                  <img src={fileUrl(s.thumb)} alt={s.description ?? `장면 ${i + 1}`} style={{ width: 74, height: 46, objectFit: "cover", borderRadius: 6, display: "block", background: "#ddd" }} />
                  <figcaption className="num faint" style={{ fontSize: 10.5 }}>{fmtTime(s.start)}</figcaption>
                </figure>
              ))}
            </div>
          )}
          <div style={{ display: "grid", gap: 4, fontSize: 12.5 }}>
            <div className="row"><span className="muted" style={{ width: 74 }}>음성 전사</span><span className={`badge ${d.transcriptStatus === "done" ? "ok" : d.transcriptStatus === "failed" ? "err" : ""}`}>{STATUS[d.transcriptStatus ?? ""] ?? "-"}</span>{d.transcriptPreview && <span className="faint grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>“{d.transcriptPreview}”</span>}</div>
            <div className="row"><span className="muted" style={{ width: 74 }}>장면 이해</span><span className={`badge ${d.visionStatus === "done" ? "ok" : d.visionStatus === "failed" ? "err" : ""}`}>{STATUS[d.visionStatus ?? ""] ?? "-"}</span></div>
            {d.meta?.hasAudio && <div className="row"><span className="muted" style={{ width: 74 }}>소리</span><span>무음 {d.silences}곳 ({d.silenceTotal.toFixed(1)}초), 강조 후보 {d.peaks.slice(0, 5).map((t) => `${t}초`).join(", ") || "없음"}</span></div>}
            {[d.transcriptNote, d.visionNote].filter(Boolean).map((n, i) => <div key={i} className="faint" style={{ fontSize: 12 }}>{n}</div>)}
          </div>
        </div>
      ))}
    </div>
  );
}

function ratioLabel(w: number, h: number) {
  const r = w / h;
  if (Math.abs(r - 16 / 9) < 0.03) return "16:9";
  if (Math.abs(r - 9 / 16) < 0.03) return "9:16";
  if (Math.abs(r - 1) < 0.03) return "1:1";
  if (Math.abs(r - 4 / 5) < 0.03) return "4:5";
  if (Math.abs(r - 4 / 3) < 0.03) return "4:3";
  return r.toFixed(2);
}

function QuestionCard({ m, project, last }: { m: ChatMessage; project: Project; last: boolean }) {
  const busy = useStudio((s) => s.chatBusy);
  const d = (m.data ?? {}) as { index?: number; canSkip?: boolean };
  const active = last && project.phase === "interview" && !busy;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className="bubble-ai">{d.index ? <span className="faint num" style={{ marginRight: 6 }}>Q{d.index}</span> : null}{m.text}</div>
      {active && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {m.options?.map((o) => <button key={o} className="chip" onClick={() => void studio.sendChat({ text: o })}>{o}</button>)}
          {d.canSkip && <button className="chip" onClick={() => void studio.sendChat({ action: "skip_questions" })}>이제 계획 세워줘</button>}
        </div>
      )}
    </div>
  );
}

function PlanCard({ m, project, onRevise }: { m: ChatMessage; project: Project; onRevise: () => void }) {
  const busy = useStudio((s) => s.chatBusy);
  const d = m.data as { planId: string; title: string; steps: string[]; format: string; targetDuration: number; stats: { clips: number; captions: number; music: number; sfx: number; duration: number }; notes: string[]; commandCount: number };
  const plan = project.plans.find((p) => p.id === d.planId);
  const active = plan?.status === "proposed" && project.phase === "plan_review";
  return (
    <div className="card">
      <div className="row" style={{ alignItems: "baseline" }}>
        <strong className="grow">{d.title}</strong>
        <span className="badge">{plan?.status === "applied" ? "적용됨" : plan?.status === "rejected" ? "수정됨" : plan?.status === "approved" ? "진행 중" : "확인 대기"}</span>
      </div>
      <div className="muted">{m.text}</div>
      <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>
        {d.steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <span className="badge">{d.format}</span>
        <span className="badge num">약 {d.stats.duration.toFixed(1)}초</span>
        <span className="badge">클립 {d.stats.clips}</span>
        <span className="badge">자막 {d.stats.captions}</span>
        <span className="badge">음악 {d.stats.music}</span>
        <span className="badge">효과음 {d.stats.sfx}</span>
        <span className="badge" title="스키마 검증을 통과한 편집 명령 수">명령 {d.commandCount}개 검증됨</span>
      </div>
      {d.notes.length > 0 && <div className="faint" style={{ fontSize: 12.5 }}>{d.notes.join(" ")}</div>}
      {active && (
        <div className="row">
          <button className="btn dark" disabled={busy} onClick={() => void studio.sendChat({ action: "approve_plan" })}>이 계획으로 편집 시작</button>
          <button className="btn" disabled={busy} onClick={onRevise}>바꿀 점 말하기</button>
        </div>
      )}
    </div>
  );
}

function ProgressCard({ m }: { m: ChatMessage }) {
  const d = (m.data ?? { steps: [], state: "running" }) as { steps: { label: string; state: string }[]; state: string };
  return (
    <div className="card flat">
      <div className="row"><strong className="grow">{m.text}</strong>{d.state === "running" ? <span className="badge live">진행 중</span> : <span className="badge ok">완료</span>}</div>
      {d.steps.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 4, fontSize: 12.5 }}>
          {d.steps.map((s, i) => (
            <li key={i} className="row" style={{ alignItems: "flex-start" }}>
              <span style={{ width: 14, flex: "0 0 auto", color: s.state === "error" ? "var(--danger)" : s.state === "warn" ? "#8a5300" : "var(--ok)" }}>{s.state === "error" ? "✕" : s.state === "warn" ? "!" : "✓"}</span>
              <span className="grow">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewCard({ m }: { m: ChatMessage }) {
  const d = (m.data ?? { issues: [], comments: [] }) as { issues: string[]; comments: string[] };
  const busy = useStudio((s) => s.chatBusy);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className="bubble-ai">{m.text}</div>
      {(d.issues.length > 0 || d.comments.length > 0) && (
        <div className="card flat" style={{ fontSize: 12.5 }}>
          <strong>검수 결과</strong>
          {d.issues.map((x, i) => <div key={`i${i}`}>• {x}</div>)}
          {d.comments.map((x, i) => <div key={`c${i}`} className="muted">• {x}</div>)}
        </div>
      )}
      {!busy && <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {["자막을 조금 더 크게", "배경음악 볼륨 낮춰줘", "색감을 더 따뜻하게"].map((t) => <button key={t} className="chip" onClick={() => void studio.sendChat({ text: t })}>{t}</button>)}
      </div>}
    </div>
  );
}

function Composer({ draft, setDraft, inputRef }: { draft: string; setDraft: (s: string) => void; inputRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const uploads = useStudio((s) => s.uploads);
  const busy = useStudio((s) => s.chatBusy);
  const [menu, setMenu] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
    folderRef.current?.setAttribute("directory", "");
  }, []);

  const mine = uploads;
  const pending = mine.some((u) => u.state === "uploading" || u.state === "queued" || u.state === "completing");
  const ready = mine.filter((u) => u.state === "done" && u.mediaId);

  const add = (files: FileList | File[] | null) => {
    if (!files) return;
    const list = Array.from(files).filter((f) => MEDIA_RE.test(f.name) || /^(video|audio|image)\//.test(f.type));
    if (!list.length) { studio.toast("영상, 이미지, 오디오 파일만 첨부할 수 있어요.", "error"); return; }
    void studio.upload(list, "project");
  };

  const send = () => {
    const text = draft.trim();
    if ((!text && !ready.length) || pending || busy) return;
    void studio.sendChat({ text, attachments: [...new Set(ready.map((u) => u.mediaId!))] });
    ready.forEach((u) => studio.removeUpload(u.key));
    setDraft("");
  };

  return (
    <div className="composer-wrap"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}>
      <WorkStatus />
      <div className={`composer ${drag ? "drag" : ""}`}>
        {mine.length > 0 && (
          <div className="att-list">
            {mine.map((u) => (
              <div key={u.key} className="att">
                <span className="att-icon">{/\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(u.name) ? "AUD" : /\.(jpe?g|png|webp|gif)$/i.test(u.name) ? "IMG" : "VID"}</span>
                <span style={{ minWidth: 0, display: "grid", gap: 3 }}>
                  <span className="att-name" title={u.name}>{u.name}</span>
                  {u.state === "error" ? <span style={{ fontSize: 11, color: "var(--danger)" }}>{u.error}</span> :
                    u.state === "done" ? <span className="faint" style={{ fontSize: 11 }}>{u.duplicate ? "이미 올린 파일과 같아서 기존 파일을 써요" : `${fmtBytes(u.size)} 업로드 완료`}</span> :
                    <span className="bar"><i style={{ width: `${(u.loaded / u.size) * 100}%` }} /></span>}
                  {u.state !== "done" && u.state !== "error" && <span className="faint num" style={{ fontSize: 10.5 }}>{Math.floor((u.loaded / u.size) * 100)}% {u.resumed ? "이어 올리는 중" : u.state === "completing" ? "마무리 중" : ""}</span>}
                </span>
                <span className="row" style={{ gap: 2 }}>
                  {u.state === "error" && <button className="btn icon sm ghost" aria-label="다시 시도" onClick={() => studio.retryUpload(u.key)}><IRefresh size={14} /></button>}
                  <button className="btn icon sm ghost" aria-label={u.state === "done" ? "첨부 제거" : "업로드 취소"} onClick={() => { if (u.state === "done" && u.mediaId && !u.duplicate && studio.state.project) void import("@/lib/client/api").then(({ api }) => api.deleteMedia(studio.state.project!.id, u.mediaId!)).then(() => studio.refreshJobs()); studio.cancelUpload(u.key); }}><IX size={14} /></button>
                </span>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={inputRef}
          rows={2}
          value={draft}
          placeholder="영상을 첨부하고 원하는 결과를 설명해 주세요"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          aria-label="메시지"
        />
        <div className="row" style={{ position: "relative" }}>
          <button className="btn icon ghost" aria-label="파일 첨부" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><IPlus /></button>
          {menu && (
            <div className="menu" style={{ bottom: 40, left: 0 }} onMouseLeave={() => setMenu(false)}>
              <button onClick={() => { fileRef.current?.click(); setMenu(false); }}><span className="row"><IFile size={15} />파일 선택 (영상, 이미지, 오디오)</span></button>
              <button onClick={() => { folderRef.current?.click(); setMenu(false); }}><span className="row"><IFolder size={15} />폴더 가져오기</span></button>
            </div>
          )}
          <span className="faint grow" style={{ fontSize: 12 }}>{pending ? "업로드가 끝나면 보낼 수 있어요" : "드래그 앤 드롭으로도 첨부할 수 있어요"}</span>
          <button className="btn dark icon" aria-label="보내기" disabled={pending || busy || (!draft.trim() && !ready.length)} onClick={send}><ISend /></button>
        </div>
      </div>
      <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <input ref={folderRef} type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
    </div>
  );
}


/** Small live status above the composer while server jobs run, so long
 *  analyses and renders never look stalled. */
function WorkStatus() {
  const project = useStudio((s) => s.project);
  const jobs = useStudio((s) => s.jobs);
  const [tick, setNow] = useState(0);
  const isActive = (st: string) => !["done", "failed", "canceled"].includes(st);
  const anyActive = jobs.some((j) => isActive(j.status));
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [anyActive]);
  if (!project || !anyActive) return null;
  // before the first tick, use the newest server timestamp (no Date.now() during render)
  const now = tick || Math.max(...jobs.map((j) => j.updatedAt));

  const mediaIds = new Set(project.media.map((m) => m.id));
  const analyze = jobs.filter((j) => j.type === "analyze" && j.mediaId && mediaIds.has(j.mediaId) && j.status !== "canceled");
  const render = jobs.find((j) => j.type === "render" && isActive(j.status));
  const rows: { title: string; detail: string; pct: number; eta?: string }[] = [];

  const activeAnalyze = analyze.filter((j) => isActive(j.status));
  if (activeAnalyze.length) {
    // only count the current batch: jobs created since the oldest still-running one, minus a minute
    const since = Math.min(...activeAnalyze.map((j) => j.createdAt)) - 60_000;
    const batch = analyze.filter((j) => j.createdAt >= since);
    const done = batch.filter((j) => j.status === "done" || j.status === "failed");
    const pct = batch.reduce((a, j) => a + (isActive(j.status) ? j.progress : 1), 0) / batch.length;
    const running = activeAnalyze.filter((j) => j.startedAt).sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
    const cur = running[0];
    const name = cur ? project.media.find((m) => m.id === cur.mediaId)?.name : undefined;
    const started = Math.min(...batch.map((j) => j.startedAt ?? j.createdAt));
    const elapsed = (now - started) / 1000;
    const eta = pct > 0.04 && elapsed > 20 ? (elapsed / pct) * (1 - pct) : undefined;
    rows.push({
      title: `영상 분석 중 · ${done.length}/${batch.length}개 완료`,
      detail: cur ? `${name ?? "파일"}: ${cur.stage}${running.length > 1 ? ` 외 ${running.length - 1}개 동시 진행` : ""}` : "대기 중",
      pct,
      eta: eta !== undefined ? `약 ${fmtDur(eta)} 남음 · ${fmtDur(elapsed)} 경과` : `${fmtDur(elapsed)} 경과`,
    });
  }
  if (render) {
    const elapsed = (now - (render.startedAt ?? render.createdAt)) / 1000;
    const eta = render.progress > 0.04 && elapsed > 10 ? (elapsed / render.progress) * (1 - render.progress) : undefined;
    rows.push({ title: "렌더링 중", detail: render.stage, pct: render.progress, eta: eta !== undefined ? `약 ${fmtDur(eta)} 남음 · ${fmtDur(elapsed)} 경과` : `${fmtDur(elapsed)} 경과` });
  }
  if (!rows.length) return null;
  return (
    <div className="work-status" role="status" aria-live="polite">
      {rows.map((r) => (
        <div key={r.title} className="ws-row">
          <div className="ws-line">
            <span className="ws-dot" />
            <strong>{r.title}</strong>
            <span className="num ws-pct">{Math.floor(r.pct * 100)}%</span>
          </div>
          <span className="bar"><i style={{ width: `${Math.max(2, r.pct * 100)}%` }} /></span>
          <div className="ws-sub"><span className="ws-detail">{r.detail}</span>{r.eta && <span className="num">{r.eta}</span>}</div>
        </div>
      ))}
    </div>
  );
}

function fmtDur(sec: number) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 ${s % 60}초`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}
