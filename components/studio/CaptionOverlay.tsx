"use client";
import { useEffect, useRef, useState } from "react";
import type { Caption, Project } from "@/lib/types";
import { layoutCaption } from "@/lib/captionLayout";
import { getPreset } from "@/lib/presets";
import { runStyle, boxStyle, blockAnimations, charAnimation } from "@/lib/client/captionCss";
import { studio, useStudio } from "@/lib/client/store";

/** One caption rendered with the shared layout + CSS keyframes at local time t. */
export function CaptionView({ cap, t, outW, outH, animOverride, selected, onDragStart }: { cap: Caption; t: number; outW: number; outH: number; animOverride?: Partial<Caption["animation"]> | null; selected?: boolean; onDragStart?: (e: React.PointerEvent) => void }) {
  const layout = layoutCaption(cap, outW, outH);
  const anim = blockAnimations(cap, t, animOverride ?? undefined);
  const box = boxStyle(layout);
  return (
    <>
      {layout.lines.map((line, li) => {
        const origin = line.align === "left" ? "0% 50%" : line.align === "right" ? "100% 50%" : "50% 50%";
        const tx = line.align === "left" ? "0" : line.align === "right" ? "-100%" : "-50%";
        let ci = line.charOffset;
        return (
          <div key={li} style={{ position: "absolute", left: line.anchorX, top: line.centerY, transform: `translate(${tx}, -50%)`, whiteSpace: "pre", pointerEvents: onDragStart ? "auto" : "none", cursor: onDragStart ? "move" : undefined, outline: selected ? "1px dashed rgba(255,138,91,.9)" : undefined, outlineOffset: 6 }} onPointerDown={onDragStart}>
            <div style={{ transformOrigin: origin, ...(anim.in ?? {}) }}>
              <div style={{ transformOrigin: origin, ...(anim.out ?? {}) }}>
                <div style={{ transformOrigin: origin, ...(anim.emphasis ?? {}) }}>
                  <span style={{ display: "inline-block", ...(box ?? {}) }}>
                    {line.runs.map((run, ri) => {
                      const st = runStyle(run, layout);
                      if (!anim.cfg.char || anim.cfg.char === "none") { ci += Array.from(run.text).length; return <span key={ri} style={st}>{run.text}</span>; }
                      return (
                        <span key={ri} style={st}>
                          {Array.from(run.text).map((ch, k) => <span key={k} style={charAnimation(anim.cfg, anim.tm, t, ci++)}>{ch}</span>)}
                        </span>
                      );
                    })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

export default function CaptionOverlay({ project, t, outW, outH, scale }: { project: Project; t: number; outW: number; outH: number; scale: number }) {
  const selection = useStudio((s) => s.selection);
  const previewPreset = useStudio((s) => s.previewPreset);
  const motionPreview = useStudio((s) => s.motionPreview);
  const selCap = selection?.type === "caption" ? project.timeline.captions.find((c) => c.id === selection.id) : undefined;
  const previewing = !!(previewPreset || motionPreview);
  const [localT, setLocalT] = useState(0);
  const dragRef = useRef<{ id: string; sx: number; sy: number; bx: number; by: number } | null>(null);

  // looping local clock for preset / motion previews (independent of the video)
  useEffect(() => {
    if (!previewing) return;
    let raf = 0;
    const t0 = performance.now();
    const loop = () => { setLocalT(((performance.now() - t0) / 1000) % 3.2); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [previewing, previewPreset, motionPreview]);

  const onDragStart = (cap: Caption) => (e: React.PointerEvent) => {
    e.stopPropagation();
    studio.select({ type: "caption", id: cap.id });
    dragRef.current = { id: cap.id, sx: e.clientX, sy: e.clientY, bx: cap.box.x, by: cap.box.y };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const nx = Math.min(0.95, Math.max(0.05, d.bx + (ev.clientX - d.sx) / scale / outW));
      const ny = Math.min(0.97, Math.max(0.03, d.by + (ev.clientY - d.sy) / scale / outH));
      studio.edit("자막 위치 이동", (p) => { const c = p.timeline.captions.find((x) => x.id === d.id); if (c) { c.box.x = Math.abs(nx - 0.5) < 0.015 ? 0.5 : nx; c.box.y = ny; } }, `drag-${d.id}`);
    };
    const up = () => { dragRef.current = null; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  let visible = project.timeline.captions.filter((c) => t >= c.start && t < c.end);
  let preview: React.ReactNode = null;
  if (previewing) {
    const base: Caption = selCap ?? { id: "__preview", start: 0, end: 3.2, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "자막 미리보기 " }, { type: "text", text: "강조", marks: [{ type: "highlight" }] }] }] }, presetId: previewPreset ?? "v-broadcast-04", animation: getPreset(previewPreset ?? undefined).defaultAnimation, box: { x: 0.5, y: 0.5, width: 0.86 }, sizeScale: 1 };
    const pc: Caption = { ...base, start: 0, end: 3.2 };
    if (previewPreset) { const pr = getPreset(previewPreset); pc.presetId = pr.id; pc.animation = { ...pr.defaultAnimation }; if (!selCap) pc.box = { ...pc.box, y: pr.posY }; }
    visible = visible.filter((c) => c.id !== selCap?.id);
    preview = <CaptionView cap={pc} t={localT} outW={outW} outH={outH} animOverride={motionPreview} />;
  }

  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: outW, height: outH, transform: `scale(${scale})`, transformOrigin: "0 0", pointerEvents: "none" }}>
      {visible.map((c) => <CaptionView key={c.id} cap={c} t={t - c.start} outW={outW} outH={outH} selected={selection?.id === c.id} onDragStart={onDragStart(c)} />)}
      {preview}
    </div>
  );
}
