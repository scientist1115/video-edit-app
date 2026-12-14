"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Project, AudioClip } from "@/lib/types";
import { layoutVideo, timelineDuration, fmtTime } from "@/lib/timeline";
import { docToPlainText, defaultCaption } from "@/lib/captionLayout";
import { fileUrl } from "@/lib/client/api";
import { studio, transport, useStudio, useTransport } from "@/lib/client/store";
import { uid } from "@/lib/id";
import { IScissors, ITrash, IText, IZoomIn, IZoomOut, IUndo, IRedo } from "../icons";

type Drag =
  | { kind: "clip-trim"; id: string; edge: "l" | "r"; x0: number; in0: number; out0: number }
  | { kind: "clip-move"; id: string; x0: number; index0: number; moved: boolean }
  | { kind: "item"; track: "captions" | "music" | "sfx"; id: string; edge: "l" | "r" | "m"; x0: number; s0: number; e0: number; moved: boolean }
  | { kind: "seek" };

export default function Timeline({ project }: { project: Project }) {
  const t = useTransport();
  const selection = useStudio((s) => s.selection);
  const canUndo = useStudio((s) => s.canUndo);
  const canRedo = useStudio((s) => s.canRedo);
  const [pps, setPps] = useState(40); // pixels per second
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const tl = project.timeline;
  const layout = useMemo(() => layoutVideo(tl.video), [tl.video]);
  const total = Math.max(timelineDuration(tl), 5);
  const width = total * pps + 200;

  // fit zoom on first load
  useEffect(() => {
    const el = scrollRef.current;
    if (el && total > 0) setPps(Math.max(8, Math.min(120, (el.clientWidth - 40) / total)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, tl.video.length === 0]);

  // keep playhead visible while playing
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !transport.playing) return;
    const x = t * pps;
    if (x > el.scrollLeft + el.clientWidth - 60) el.scrollLeft = x - 60;
  }, [t, pps]);

  const timeAt = (clientX: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + el.scrollLeft) / pps);
  };

  const snapPoints = useMemo(() => [0, ...layout.flatMap((l) => [l.start, l.end]), ...tl.captions.flatMap((c) => [c.start, c.end])], [layout, tl.captions]);
  const snap = (v: number) => {
    const th = 6 / pps;
    for (const s of [...snapPoints, transport.time]) if (Math.abs(s - v) < th) return s;
    return v;
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (d.kind === "seek") { transport.seek(timeAt(e.clientX)); return; }
      const dt = (e.clientX - d.x0) / pps;
      if (d.kind === "clip-trim") {
        studio.edit("클립 길이 조절", (p) => {
          const c = p.timeline.video.find((x) => x.id === d.id);
          if (!c) return;
          const m = p.media.find((x) => x.id === c.mediaId);
          const max = m?.kind === "image" ? 3600 : m?.meta?.duration ?? d.out0;
          if (d.edge === "l") c.in = Math.min(d.out0 - 0.2, Math.max(0, d.in0 + dt));
          else c.out = Math.max(d.in0 + 0.2, Math.min(max, d.out0 + dt));
        }, `trim-${d.id}`);
      } else if (d.kind === "clip-move") {
        if (Math.abs(e.clientX - d.x0) < 4 && !d.moved) return;
        d.moved = true;
        const tt = timeAt(e.clientX);
        const target = layout.findIndex((l) => tt < (l.start + l.end) / 2);
        const to = target < 0 ? layout.length - 1 : target;
        const curIndex = studio.state.project!.timeline.video.findIndex((c) => c.id === d.id);
        if (to !== curIndex) studio.edit("클립 순서 변경", (p) => { const i = p.timeline.video.findIndex((c) => c.id === d.id); const [c] = p.timeline.video.splice(i, 1); p.timeline.video.splice(Math.min(to, p.timeline.video.length), 0, c); }, `move-${d.id}`);
      } else if (d.kind === "item") {
        if (Math.abs(e.clientX - d.x0) < 3 && !d.moved) return;
        d.moved = true;
        studio.edit(d.track === "captions" ? "자막 시간 조절" : "오디오 시간 조절", (p) => {
          const list = p.timeline[d.track] as { id: string; start: number; end: number; offset?: number }[];
          const it = list.find((x) => x.id === d.id);
          if (!it) return;
          if (d.edge === "m") { const len = d.e0 - d.s0; const s = Math.max(0, snap(d.s0 + dt)); it.start = s; it.end = s + len; }
          else if (d.edge === "l") it.start = Math.min(d.e0 - 0.1, Math.max(0, snap(d.s0 + dt)));
          else it.end = Math.max(d.s0 + 0.1, snap(d.e0 + dt));
          if (d.track === "captions") (list as { start: number }[]).sort((a, b) => a.start - b.start);
        }, `item-${d.id}`);
      }
    };
    const up = () => { drag.current = null; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  });

  const selectedClip = selection?.type === "clip" ? tl.video.find((c) => c.id === selection.id) : undefined;

  const split = () => {
    const now = transport.time;
    const pl = layout.find((l) => now > l.start + 0.1 && now < l.end - 0.1);
    if (pl) {
      studio.edit("클립 자르기", (p) => {
        const i = p.timeline.video.findIndex((c) => c.id === pl.clip.id);
        const c = p.timeline.video[i];
        const cut = c.in + (now - pl.start);
        const b = { ...structuredClone(c), id: uid("c"), in: cut, transition: undefined };
        c.out = cut;
        p.timeline.video.splice(i + 1, 0, b);
      });
      return;
    }
    studio.toast("재생 헤드를 자를 클립 위에 두세요.");
  };

  const del = () => {
    if (!selection) return;
    const label = { clip: "클립 삭제", caption: "자막 삭제", music: "음악 삭제", sfx: "효과음 삭제" }[selection.type];
    studio.edit(label, (p) => {
      if (selection.type === "clip") p.timeline.video = p.timeline.video.filter((c) => c.id !== selection.id);
      if (selection.type === "caption") p.timeline.captions = p.timeline.captions.filter((c) => c.id !== selection.id);
      if (selection.type === "music") p.timeline.music = p.timeline.music.filter((c) => c.id !== selection.id);
      if (selection.type === "sfx") p.timeline.sfx = p.timeline.sfx.filter((c) => c.id !== selection.id);
    });
    studio.select(null);
  };

  const addCaption = () => {
    const id = uid("t");
    const now = transport.time;
    const last = [...tl.captions].reverse().find((c) => c.start <= now);
    studio.edit("자막 추가", (p) => {
      const c = defaultCaption(id, now, Math.min(now + 2, Math.max(now + 0.5, timelineDuration(p.timeline))), "새 자막", last?.presetId);
      p.timeline.captions.push(c);
      p.timeline.captions.sort((a, b) => a.start - b.start);
    });
    studio.select({ type: "caption", id });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && studio.state.selection) { e.preventDefault(); del(); }
      if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) split();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const ticks = useMemo(() => {
    const step = pps > 80 ? 1 : pps > 30 ? 2 : pps > 12 ? 5 : 10;
    return Array.from({ length: Math.ceil(total / step) + 2 }, (_, i) => i * step);
  }, [pps, total]);

  const itemStyle = (s: number, e: number): React.CSSProperties => ({ left: s * pps, width: Math.max(4, (e - s) * pps) });

  const audioItem = (c: AudioClip, track: "music" | "sfx") => {
    const m = c.source.type === "media" ? project.media.find((x) => x.id === (c.source as { mediaId: string }).mediaId) : undefined;
    const sel = selection?.id === c.id;
    return (
      <div key={c.id} className={`tl-item ${track} ${sel ? "sel" : ""}`} style={itemStyle(c.start, c.end)}
        onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: track, id: c.id }); drag.current = { kind: "item", track, id: c.id, edge: "m", x0: e.clientX, s0: c.start, e0: c.end, moved: false }; }}>
        {m?.waveform && <Wave peaks={m.waveform} from={c.offset / (m.meta?.duration || 1)} to={(c.offset + c.end - c.start) / (m.meta?.duration || 1)} />}
        <span className="grip l" onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: track, id: c.id }); drag.current = { kind: "item", track, id: c.id, edge: "l", x0: e.clientX, s0: c.start, e0: c.end, moved: false }; }} />
        <span className="lbl">{c.label ?? m?.name ?? (c.source.type === "synth" ? c.source.sfxId : "")}{c.auto ? " (자동)" : ""}</span>
        <span className="grip r" onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: track, id: c.id }); drag.current = { kind: "item", track, id: c.id, edge: "r", x0: e.clientX, s0: c.start, e0: c.end, moved: false }; }} />
      </div>
    );
  };

  return (
    <div className="tl">
      <div className="tl-tools">
        <button className="btn icon sm ghost" aria-label="실행 취소" disabled={!canUndo} onClick={() => studio.undo()}><IUndo size={15} /></button>
        <button className="btn icon sm ghost" aria-label="다시 실행" disabled={!canRedo} onClick={() => studio.redo()}><IRedo size={15} /></button>
        <span style={{ width: 1, height: 18, background: "var(--line)" }} />
        <button className="btn sm ghost" onClick={split} title="재생 헤드 위치에서 자르기 (S)"><IScissors size={14} /> 자르기</button>
        <button className="btn sm ghost" onClick={addCaption}><IText size={14} /> 자막 추가</button>
        <button className="btn sm ghost danger" onClick={del} disabled={!selection} title="선택 항목 삭제 (Delete)"><ITrash size={14} /> 삭제</button>
        <span className="grow" />
        {selectedClip && <span className="faint num" style={{ fontSize: 11.5 }}>{fmtTime(selectedClip.in)}–{fmtTime(selectedClip.out)}</span>}
        <button className="btn icon sm ghost" aria-label="축소" onClick={() => setPps((p) => Math.max(4, p / 1.4))}><IZoomOut size={15} /></button>
        <button className="btn icon sm ghost" aria-label="확대" onClick={() => setPps((p) => Math.min(300, p * 1.4))}><IZoomIn size={15} /></button>
      </div>
      <div className="tl-body">
        <div className="tl-heads">
          <div />
          <div>영상</div><div>자막</div><div>음악</div><div>효과음</div>
        </div>
        <div className="tl-scroll scroll" ref={scrollRef}>
          <div className="tl-inner" style={{ width }}>
            <div className="tl-ruler" onPointerDown={(e) => { transport.seek(timeAt(e.clientX)); drag.current = { kind: "seek" }; }}>
              {ticks.map((s) => <span key={s} style={{ left: s * pps }}>{fmtTime(s, false)}</span>)}
              {ticks.map((s) => <b key={`b${s}`} style={{ left: s * pps }} />)}
            </div>
            <div className="tl-track" onPointerDown={(e) => { transport.seek(timeAt(e.clientX)); studio.select(null); }}>
              {layout.map((pl) => {
                const m = project.media.find((x) => x.id === pl.clip.mediaId);
                const sel = selection?.id === pl.clip.id;
                return (
                  <div key={pl.clip.id} className={`tl-item video ${sel ? "sel" : ""}`} style={{ ...itemStyle(pl.start, pl.end), backgroundImage: m?.thumb ? `url(${fileUrl(m.thumb)})` : undefined, zIndex: sel ? 3 : 1 }}
                    onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: "clip", id: pl.clip.id }); drag.current = { kind: "clip-move", id: pl.clip.id, x0: e.clientX, index0: pl.index, moved: false }; }}>
                    {pl.transIn > 0 && <span className="tl-trans" style={{ left: 0, width: pl.transIn * pps }} title={pl.clip.transition?.type} />}
                    <span className="grip l" onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: "clip", id: pl.clip.id }); drag.current = { kind: "clip-trim", id: pl.clip.id, edge: "l", x0: e.clientX, in0: pl.clip.in, out0: pl.clip.out }; }} />
                    <span className="lbl">{pl.clip.label ?? m?.name}</span>
                    <span className="grip r" onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: "clip", id: pl.clip.id }); drag.current = { kind: "clip-trim", id: pl.clip.id, edge: "r", x0: e.clientX, in0: pl.clip.in, out0: pl.clip.out }; }} />
                  </div>
                );
              })}
            </div>
            <div className="tl-track" onPointerDown={(e) => { transport.seek(timeAt(e.clientX)); studio.select(null); }}>
              {tl.captions.map((c) => (
                <div key={c.id} className={`tl-item caption ${selection?.id === c.id ? "sel" : ""}`} style={itemStyle(c.start, c.end)}
                  onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: "caption", id: c.id }); drag.current = { kind: "item", track: "captions", id: c.id, edge: "m", x0: e.clientX, s0: c.start, e0: c.end, moved: false }; }}
                  onDoubleClick={() => transport.seek(c.start)}>
                  <span className="grip l" onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: "caption", id: c.id }); drag.current = { kind: "item", track: "captions", id: c.id, edge: "l", x0: e.clientX, s0: c.start, e0: c.end, moved: false }; }} />
                  <span className="lbl">{docToPlainText(c.doc).replace(/\n/g, " ")}</span>
                  <span className="grip r" onPointerDown={(e) => { e.stopPropagation(); studio.select({ type: "caption", id: c.id }); drag.current = { kind: "item", track: "captions", id: c.id, edge: "r", x0: e.clientX, s0: c.start, e0: c.end, moved: false }; }} />
                </div>
              ))}
            </div>
            <div className="tl-track" onPointerDown={(e) => { transport.seek(timeAt(e.clientX)); studio.select(null); }}>{tl.music.map((c) => audioItem(c, "music"))}</div>
            <div className="tl-track" onPointerDown={(e) => { transport.seek(timeAt(e.clientX)); studio.select(null); }}>{tl.sfx.map((c) => audioItem(c, "sfx"))}</div>
            <div className="playhead" style={{ left: t * pps }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Wave({ peaks, from, to }: { peaks: number[]; from: number; to: number }) {
  const a = Math.max(0, Math.floor(from * peaks.length)), b = Math.min(peaks.length, Math.ceil(to * peaks.length));
  const slice = peaks.slice(a, b);
  const n = Math.min(200, slice.length);
  if (!n) return null;
  const pts = Array.from({ length: n }, (_, i) => slice[Math.floor((i / n) * slice.length)]);
  const d = pts.map((p, i) => `M${i} ${10 - p * 9}V${10 + p * 9}`).join("");
  return <svg className="wave" viewBox={`0 0 ${n} 20`} preserveAspectRatio="none"><path d={d} stroke="#111" strokeWidth={0.6} /></svg>;
}
