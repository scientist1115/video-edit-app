"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Project, Caption } from "@/lib/types";
import { PRESETS, CATEGORIES, type CaptionPreset } from "@/lib/presets";
import { studio } from "@/lib/client/store";
import { CaptionView } from "./CaptionOverlay";
import { defaultCaption } from "@/lib/captionLayout";
import { transport } from "@/lib/client/store";
import { uid } from "@/lib/id";
import { timelineDuration } from "@/lib/timeline";

function isLight(p: CaptionPreset) {
  const c = p.mode === "box" ? null : p.color;
  if (!c) return false;
  const n = parseInt(c.slice(1, 7), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l < 0.35 && !p.outline;
}

function Tile({ p }: { p: CaptionPreset }) {
  const cap: Caption = useMemo(() => { const c = defaultCaption("tile", 0, 3, "자막 예시", p.id); c.box = { x: 0.5, y: 0.5, width: 1 }; c.doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "자막 " }, { type: "text", text: "예시", marks: [{ type: "highlight" }] }] }] }; return c; }, [p.id]);
  // Render the caption in a real 1080×1080 frame (true proportions for size,
  // outline and box) and show a zoomed crop around it, sized to the tile.
  const ref = useRef<HTMLDivElement>(null);
  const [tw, setTw] = useState(150);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTw(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const S = 1080, CROP = 640;
  const d = tw / CROP;
  return (
    <div ref={ref} style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: "50%", top: "46%", width: S, height: S, transform: `translate(-50%, -50%) scale(${d})`, transformOrigin: "50% 50%" }}>
        <CaptionView cap={cap} t={2} outW={S} outH={S} selected={false} />
      </div>
    </div>
  );
}

export default function PresetPanel({ project }: { project: Project }) {
  const [group, setGroup] = useState<"all" | "variety" | "general">("all");
  const [cat, setCat] = useState<string>("all");
  const [q, setQ] = useState("");
  const sel = studio.state.selection;
  const cap = sel?.type === "caption" ? project.timeline.captions.find((c) => c.id === sel.id) : undefined;

  const list = PRESETS.filter((p) => (group === "all" || p.group === group) && (cat === "all" || p.category === cat) && (!q || `${p.name} ${p.categoryLabel} ${p.font}`.toLowerCase().includes(q.toLowerCase())));
  const cats = CATEGORIES.filter((c) => group === "all" || c.group === group);

  const apply = (p: CaptionPreset, all = false) => {
    if (all) { studio.command("모든 자막 스타일", [{ op: "style_all_captions", presetId: p.id }]); return; }
    if (cap) {
      studio.edit("자막 프리셋 적용", (pr) => { const c = pr.timeline.captions.find((x) => x.id === cap.id); if (c) { c.presetId = p.id; c.animation = { ...p.defaultAnimation }; c.box.y = p.posY; } });
    } else {
      const id = uid("t");
      const now = transport.time;
      studio.edit("자막 추가", (pr) => { const c = defaultCaption(id, now, Math.min(now + 2.5, Math.max(now + 0.5, timelineDuration(pr.timeline) || now + 2.5)), "새 자막", p.id); pr.timeline.captions.push(c); pr.timeline.captions.sort((a, b) => a.start - b.start); });
      studio.select({ type: "caption", id });
    }
  };

  return (
    <div className="panel" onMouseLeave={() => studio.setPreviewPreset(null)}>
      <div className="row">
        {(["all", "variety", "general"] as const).map((g) => <button key={g} className={`chip ${group === g ? "on" : ""}`} onClick={() => { setGroup(g); setCat("all"); }}>{g === "all" ? "전체 200" : g === "variety" ? "예능 100" : "일반 100"}</button>)}
      </div>
      <input className="input" placeholder="프리셋 검색 (이름, 분류, 글꼴)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="프리셋 검색" />
      <div className="row scroll" style={{ gap: 6, paddingBottom: 4 }}>
        <button className={`chip ${cat === "all" ? "on" : ""}`} onClick={() => setCat("all")}>모든 분류</button>
        {cats.map((c) => <button key={c.key} className={`chip ${cat === c.key ? "on" : ""}`} onClick={() => setCat(c.key)} style={{ flex: "0 0 auto" }}>{c.label}</button>)}
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>{cap ? "마우스를 올리면 가운데 화면에서 미리 보고, 누르면 선택한 자막에 적용해요." : "자막을 고르지 않았으면 누를 때 재생 헤드 위치에 새 자막을 만들어요."} {list.length}개</p>
      <div className="preset-grid">
        {list.map((p) => (
          <button key={p.id} className={`preset ${isLight(p) ? "light" : ""} ${cap?.presetId === p.id ? "on" : ""}`} title={`${p.categoryLabel}: ${p.name} (${p.font})`}
            onMouseEnter={() => studio.setPreviewPreset(p.id)} onFocus={() => studio.setPreviewPreset(p.id)} onBlur={() => studio.setPreviewPreset(null)}
            onClick={() => apply(p)}>
            <Tile p={p} />
            <em>{p.name}</em>
          </button>
        ))}
      </div>
      {cap && project.timeline.captions.length > 1 && (
        <button className="btn" onClick={() => apply(PRESETS.find((p) => p.id === cap.presetId)!, true)}>현재 프리셋을 모든 자막에 적용</button>
      )}
    </div>
  );
}
