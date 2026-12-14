"use client";
import { useState } from "react";
import type { Project, Job, MediaAsset } from "@/lib/types";
import { studio, useStudio, transport } from "@/lib/client/store";
import { api, fileUrl, fmtBytes } from "@/lib/client/api";
import { fmtTime } from "@/lib/timeline";

export const JOB_STATUS: Record<string, string> = { queued: "대기 중", analyzing: "분석 중", planning: "편집 계획 수립 중", editing: "편집 중", rendering: "렌더링 중", done: "완료", failed: "실패", canceled: "취소됨" };

export function JobRow({ job }: { job: Job }) {
  const active = !["done", "failed", "canceled"].includes(job.status);
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <div className="row" style={{ fontSize: 12.5 }}>
        <span className={`badge ${job.status === "failed" ? "err" : job.status === "done" ? "ok" : active ? "live" : ""}`}>{JOB_STATUS[job.status] ?? job.status}</span>
        <span className="grow muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{job.stage}</span>
        {active && <button className="btn sm" onClick={() => void studio.cancelJob(job.id)}>취소</button>}
        {(job.status === "failed" || job.status === "canceled") && <button className="btn sm" onClick={() => void studio.retryJob(job.id)}>다시 시도</button>}
      </div>
      {active && <span className="bar"><i style={{ width: `${Math.round(job.progress * 100)}%` }} /></span>}
      {job.error && <span style={{ fontSize: 12, color: "var(--danger)" }}>{job.error}</span>}
    </div>
  );
}

export default function MediaPanel({ project }: { project: Project }) {
  const jobs = useStudio((s) => s.jobs);
  const [open, setOpen] = useState<string | null>(null);
  const videos = project.media.filter((m) => !m.libraryId);
  return (
    <div className="panel">
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>이 프로젝트에 연결된 원본 파일이에요. 채팅 입력창에서 더 올릴 수 있어요.</p>
      {videos.length === 0 && <span className="faint">아직 파일이 없어요.</span>}
      {videos.map((m) => {
        const job = jobs.find((j) => j.id === m.jobId) ?? jobs.find((j) => j.mediaId === m.id);
        return (
          <div key={m.id} className="card" style={{ gap: 8 }}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              {m.thumb ? <img src={fileUrl(m.thumb)} alt="" style={{ width: 64, height: 40, objectFit: "cover", borderRadius: 6 }} /> : <span className="att-icon" style={{ width: 64, height: 40 }}>{m.kind.toUpperCase().slice(0, 3)}</span>}
              <span className="grow" style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</div>
                <div className="faint num" style={{ fontSize: 11 }}>{fmtBytes(m.size)}{m.meta ? ` ${fmtTime(m.meta.duration)}` : ""}{m.meta?.width ? ` ${m.meta.width}×${m.meta.height}` : ""}{m.meta?.fps ? ` ${m.meta.fps}fps` : ""}</div>
              </span>
            </div>
            {job && (m.status !== "ready" || !["done"].includes(job.status)) && <JobRow job={job} />}
            {m.status === "ready" && (
              <div className="row" style={{ flexWrap: "wrap" }}>
                {m.kind !== "audio" && <button className="btn sm" onClick={() => studio.command("클립 추가", [{ op: "add_clip", mediaId: m.id, in: 0, out: m.kind === "image" ? 3 : m.meta?.duration ?? 1 }])}>타임라인 끝에 추가</button>}
                {m.analysis && <button className="btn sm" onClick={() => setOpen(open === m.id ? null : m.id)}>{open === m.id ? "분석 닫기" : "분석 보기"}</button>}
                <button className="btn sm danger" onClick={() => { if (confirm(`'${m.name}'을(를) 프로젝트에서 삭제할까요? 타임라인에서도 빠집니다.`)) void api.deleteMedia(project.id, m.id).then(() => studio.refreshJobs()); }}>삭제</button>
              </div>
            )}
            {open === m.id && m.analysis && <Analysis m={m} />}
          </div>
        );
      })}
    </div>
  );
}

function Analysis({ m }: { m: MediaAsset }) {
  const a = m.analysis!;
  return (
    <div style={{ display: "grid", gap: 8, fontSize: 12.5 }}>
      <span className="label">장면 {a.scenes.length}개</span>
      <div style={{ display: "grid", gap: 6 }}>
        {a.scenes.map((s, i) => (
          <button key={i} className="row" style={{ border: 0, background: "transparent", padding: 0, textAlign: "left", alignItems: "flex-start" }} onClick={() => transport.seek(s.start)}>
            {s.thumb && <img src={fileUrl(s.thumb)} alt="" style={{ width: 56, height: 34, objectFit: "cover", borderRadius: 4, flex: "0 0 auto" }} />}
            <span><span className="num faint">{fmtTime(s.start)}–{fmtTime(s.end)}</span> {s.description ?? ""}{s.highlight !== undefined ? <span className="faint"> 강조도 {Math.round(s.highlight * 100)}</span> : null}</span>
          </button>
        ))}
      </div>
      <span className="label">음성 전사 ({a.transcriptStatus})</span>
      {a.transcript.length ? a.transcript.map((t, i) => <div key={i}><span className="num faint">{fmtTime(t.start)}</span> {t.text}</div>) : <span className="faint">{a.transcriptNote ?? "없음"}</span>}
      {a.silences.length > 0 && <><span className="label">무음 구간</span><span className="num faint">{a.silences.map((s) => `${s.start.toFixed(1)}–${s.end.toFixed(1)}`).join(", ")}</span></>}
    </div>
  );
}
