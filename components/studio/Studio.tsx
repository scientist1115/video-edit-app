"use client";
import { useState } from "react";
import { studio, useStudio } from "@/lib/client/store";
import Preview from "./Preview";
import Timeline from "./Timeline";
import CaptionPanel from "./CaptionPanel";
import PresetPanel from "./PresetPanel";
import MotionPanel from "./MotionPanel";
import AudioPanel from "./AudioPanel";
import ClipPanel from "./ClipPanel";
import MediaPanel from "./MediaPanel";
import StoragePanel from "./StoragePanel";
import ModelsPanel from "./ModelsPanel";
import ExportModal from "./ExportModal";
import { IUndo, IRedo } from "../icons";

const TABS = [
  ["caption", "자막"], ["preset", "프리셋"], ["motion", "모션"], ["audio", "음악·효과음"], ["clip", "클립·색감"], ["media", "미디어"], ["storage", "저장소"], ["ai", "AI 모델"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function Studio({ onMenu }: { onMenu: () => void }) {
  void onMenu;
  const project = useStudio((s) => s.project)!;
  const saveState = useStudio((s) => s.saveState);
  const selection = useStudio((s) => s.selection);
  const canUndo = useStudio((s) => s.canUndo);
  const canRedo = useStudio((s) => s.canRedo);
  const jobs = useStudio((s) => s.jobs);
  const [tab, setTab] = useState<Tab>("caption");
  const [exportOpen, setExportOpen] = useState(false);
  const [prevSel, setPrevSel] = useState(selection);
  if (selection !== prevSel) {
    setPrevSel(selection);
    if (selection) setTab((t) => selection.type === "caption" ? (t === "preset" || t === "motion" ? t : "caption") : selection.type === "clip" ? "clip" : "audio");
  }

  const rendering = jobs.find((j) => j.type === "render" && !["done", "failed", "canceled"].includes(j.status));
  const saveLabel = { saved: "저장됨", dirty: "저장 대기", saving: "저장 중", offline: "오프라인: 기기에 보관 중", error: "저장 실패: 다시 시도 중" }[saveState];

  return (
    <section className="studio" aria-label="편집 스튜디오">
      <header className="topbar">
        <input key={project.name} className="name" defaultValue={project.name} aria-label="프로젝트 이름" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== project.name) studio.rename(v); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        <span className="row faint" style={{ fontSize: 12, gap: 6 }}><i className={`save-dot ${saveState}`} />{saveLabel}</span>
        <span className="grow" />
        <button className="btn icon ghost hide-sm" aria-label="실행 취소" disabled={!canUndo} onClick={() => studio.undo()}><IUndo /></button>
        <button className="btn icon ghost hide-sm" aria-label="다시 실행" disabled={!canRedo} onClick={() => studio.redo()}><IRedo /></button>
        {rendering && <span className="badge live hide-sm">렌더링 {Math.round(rendering.progress * 100)}%</span>}
        <button className="btn export" onClick={() => setExportOpen(true)}>내보내기</button>
      </header>
      <div className="mid">
        <Preview project={project} />
        <aside className="inspector" aria-label="편집 패널">
          <nav className="tabs scroll" role="tablist">
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
          </nav>
          <div className="scroll" style={{ minHeight: 0 }}>
            {tab === "caption" && <CaptionPanel project={project} onPresets={() => setTab("preset")} />}
            {tab === "preset" && <PresetPanel project={project} />}
            {tab === "motion" && <MotionPanel project={project} />}
            {tab === "audio" && <AudioPanel project={project} />}
            {tab === "clip" && <ClipPanel project={project} />}
            {tab === "media" && <MediaPanel project={project} />}
            {tab === "storage" && <StoragePanel project={project} />}
            {tab === "ai" && <ModelsPanel />}
          </div>
        </aside>
      </div>
      <Timeline project={project} />
      {exportOpen && <ExportModal project={project} onClose={() => setExportOpen(false)} />}
    </section>
  );
}
