"use client";
import { studio, useStudio } from "@/lib/client/store";
import { fileUrl } from "@/lib/client/api";
import { IPlus, ITrash, IX } from "./icons";

const PHASE: Record<string, string> = { intake: "시작", analyzing: "분석 중", interview: "질문 중", plan_review: "계획 확인", editing: "편집 중", ready: "편집 완료" };

function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return new Date(t).toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}

export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const projects = useStudio((s) => s.projects);
  const current = useStudio((s) => s.projectId);
  return (
    <aside className={`rail ${open ? "open" : ""}`} aria-label="프로젝트 히스토리">
      <div className="rail-head">
        <span className="brand grow">AI Creative Studio</span>
        <button className="btn icon sm ghost" onClick={onClose} aria-label="닫기" style={{ display: open ? undefined : "none" }}><IX /></button>
      </div>
      <div style={{ padding: "0 10px 10px" }}>
        <button className="btn" style={{ width: "100%" }} onClick={() => { void studio.open(null); onClose(); }}><IPlus /> 새 영상 작업</button>
      </div>
      <div className="label" style={{ padding: "6px 16px" }}>프로젝트</div>
      <div className="scroll" style={{ flex: 1, paddingBottom: 12 }}>
        {projects.length === 0 && <p className="faint" style={{ padding: "4px 16px", fontSize: 12.5 }}>영상을 올리면 대화와 편집 기록이 여기에 프로젝트로 저장돼요.</p>}
        {projects.map((p) => (
          <div key={p.id} className="row" style={{ position: "relative" }}>
            <button className={`proj ${p.id === current ? "on" : ""}`} onClick={() => { void studio.open(p.id); onClose(); }}>
              <span className="proj-thumb" style={{ backgroundImage: p.thumb ? `url(${fileUrl(p.thumb)})` : undefined }} />
              <span style={{ minWidth: 0 }}>
                <div className="proj-name">{p.name}</div>
                <div className="proj-meta row" style={{ gap: 8 }}><span>{PHASE[p.phase] ?? p.phase}</span><span>{ago(p.updatedAt)}</span>{p.renderCount ? <span>결과물 {p.renderCount}</span> : null}</div>
              </span>
            </button>
            {p.id === current && (
              <button className="btn icon sm ghost" style={{ position: "absolute", right: 12 }} aria-label="프로젝트 삭제" onClick={() => { if (confirm(`'${p.name}' 프로젝트와 모든 파일을 삭제할까요?`)) void studio.deleteProject(p.id); }}><ITrash size={14} /></button>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
