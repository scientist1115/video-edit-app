"use client";
import { useEffect, useState } from "react";
import { studio, useStudio, transport } from "@/lib/client/store";
import Sidebar from "./Sidebar";
import Chat from "./Chat";
import Studio from "./studio/Studio";

export default function App() {
  const project = useStudio((s) => s.project);
  const toast = useStudio((s) => s.toast);
  const [railOpen, setRailOpen] = useState(false);
  const [view, setView] = useState<"chat" | "studio" | "edit">("chat");

  useEffect(() => { void studio.boot(); }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.closest("input, textarea, select, [contenteditable=true]");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) studio.redo(); else studio.undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void studio.flushSave();
      } else if (e.code === "Space" && !typing && project?.timeline.video.length) {
        e.preventDefault();
        transport.setPlaying(!transport.playing);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [project?.timeline.video.length]);

  const hasStudio = !!project && (project.media.some((m) => m.kind !== "audio") || project.timeline.video.length > 0);

  return (
    <div className="shell ui-motion">
      <Sidebar open={railOpen} onClose={() => setRailOpen(false)} />
      <div className={`work ${hasStudio ? "split" : "solo"}`} data-view={view} style={{ gridTemplateRows: hasStudio ? undefined : "1fr" }}>
        <Chat solo={!hasStudio} onMenu={() => setRailOpen(true)} />
        {hasStudio && <Studio onMenu={() => setRailOpen(true)} />}
        {hasStudio && (
          <nav className="mobile-tabs" aria-label="화면 전환">
            {(["chat", "studio", "edit"] as const).map((v) => (
              <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{v === "chat" ? "AI 채팅" : v === "studio" ? "미리보기·타임라인" : "편집 패널"}</button>
            ))}
          </nav>
        )}
      </div>
      {toast && <div className={`toast ${toast.tone === "error" ? "error" : ""}`} role="status">{toast.text}</div>}
    </div>
  );
}
