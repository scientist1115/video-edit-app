"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Project, VideoClip, AudioClip } from "@/lib/types";
import { layoutVideo, timelineDuration, clipAt, fmtTime } from "@/lib/timeline";
import { computeFraming } from "@/lib/framing";
import { gradeToCss } from "@/lib/color";
import { fileUrl } from "@/lib/client/api";
import { transport, useTransport, usePlaying, studio } from "@/lib/client/store";
import { playSfx, audioCtx } from "@/lib/client/sfxSynth";
import CaptionOverlay from "./CaptionOverlay";
import { IPlay, IPause, ICrop } from "../icons";

interface Slot { clipId: string | null; mediaId: string | null }

export default function Preview({ project }: { project: Project }) {
  const t = useTransport();
  const playing = usePlaying();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [guides, setGuides] = useState(false);
  const vids = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)];
  const imgs = [useRef<HTMLImageElement>(null), useRef<HTMLImageElement>(null)];
  const slots = useRef<Slot[]>([{ clipId: null, mediaId: null }, { clipId: null, mediaId: null }]);
  const audioEls = useRef(new Map<string, HTMLAudioElement>());
  const fired = useRef(new Set<string>());
  const lastT = useRef(0);
  const clock = useRef({ perf: 0, t: 0 });

  const outW = project.output.width, outH = project.output.height;
  const layout = useMemo(() => layoutVideo(project.timeline.video), [project.timeline.video]);
  const total = timelineDuration(project.timeline);
  const mediaById = useMemo(() => new Map(project.media.map((m) => [m.id, m])), [project.media]);

  // fit frame into canvas
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const s = Math.min((r.width - 36) / outW, (r.height - 36) / outH);
      setBox({ w: Math.max(10, outW * s), h: Math.max(10, outH * s) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [outW, outH]);
  const scale = box.w / outW || 0;

  // audio elements for media-based music / sfx clips
  useEffect(() => {
    const want = new Map<string, AudioClip>();
    [...project.timeline.music, ...project.timeline.sfx].forEach((c) => { if (c.source.type === "media") want.set(c.id, c); });
    for (const [id, el] of audioEls.current) if (!want.has(id)) { el.pause(); el.src = ""; audioEls.current.delete(id); }
    for (const [id, c] of want) {
      const m = mediaById.get((c.source as { mediaId: string }).mediaId);
      const src = fileUrl(m?.proxy ?? m?.original);
      let el = audioEls.current.get(id);
      if (!el) { el = new Audio(); el.preload = "auto"; audioEls.current.set(id, el); }
      if (el.dataset.src !== src) { el.src = src; el.dataset.src = src; }
    }
  }, [project.timeline.music, project.timeline.sfx, mediaById]);

  useEffect(() => () => { audioEls.current.forEach((el) => { el.pause(); el.src = ""; }); }, []);

  // playback clock
  useEffect(() => {
    if (!playing) {
      vids.forEach((v) => v.current?.pause());
      audioEls.current.forEach((a) => a.pause());
      return;
    }
    if (transport.time >= total - 0.05) transport.seek(0);
    audioCtx();
    clock.current = { perf: performance.now(), t: transport.time };
    fired.current.clear();
    lastT.current = transport.time;
    let raf = 0;
    const tick = () => {
      const nt = clock.current.t + (performance.now() - clock.current.perf) / 1000;
      if (nt >= total) { transport.seek(total); transport.setPlaying(false); return; }
      transport.time = nt;
      transport.emit();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, total]);

  // seek while playing → re-anchor clock
  useEffect(() => {
    const off = transport.subscribe(() => {
      if (Math.abs(transport.time - lastT.current) > 0.3 && playing) {
        clock.current = { perf: performance.now(), t: transport.time };
        fired.current.clear();
      }
    });
    return () => { off(); };
  }, [playing]);

  // per-frame sync of video slots, audio, sfx
  useEffect(() => {
    const cur = clipAt(layout, t);
    const idx = cur ? cur.index : -1;
    const inTrans = cur && cur.transIn > 0 && t < cur.start + cur.transIn ? layout[idx - 1] : undefined;
    const other = inTrans ?? layout[idx + 1];
    const wanted = [cur, other].filter(Boolean) as typeof layout;
    // keep clips in the slots they already occupy
    const assign: (typeof layout[0] | undefined)[] = [undefined, undefined];
    wanted.forEach((pl) => { const s = slots.current.findIndex((x) => x.clipId === pl.clip.id); if (s >= 0) assign[s] = pl; });
    wanted.forEach((pl) => { if (assign.includes(pl)) return; const s = assign[0] ? 1 : 0; if (!assign[s]) assign[s] = pl; });

    assign.forEach((pl, s) => {
      const v = vids[s].current, img = imgs[s].current;
      if (!v || !img) return;
      if (!pl) { v.style.visibility = "hidden"; img.style.visibility = "hidden"; v.pause(); slots.current[s] = { clipId: null, mediaId: null }; return; }
      const c = pl.clip;
      const m = mediaById.get(c.mediaId);
      if (!m) return;
      const isImg = m.kind === "image";
      const el: HTMLVideoElement | HTMLImageElement = isImg ? img : v;
      const src = fileUrl(m.proxy ?? m.original);
      if (isImg) { if (img.dataset.src !== src) { img.src = src; img.dataset.src = src; } v.pause(); v.style.visibility = "hidden"; }
      else { if (v.dataset.src !== src) { v.src = src; v.dataset.src = src; } img.style.visibility = "hidden"; }
      slots.current[s] = { clipId: c.id, mediaId: c.mediaId };
      // framing
      const fr = computeFraming(m.meta?.width ?? outW, m.meta?.height ?? outH, outW, outH, c.zoom, c.focusX, c.focusY);
      Object.assign(el.style, { left: `${-fr.offsetX * scale}px`, top: `${-fr.offsetY * scale}px`, width: `${fr.scaledW * scale}px`, height: `${fr.scaledH * scale}px`, filter: gradeToCss(c.color) });
      // visibility & transition look
      const active = pl === cur;
      let opacity = 1, transform = "";
      if (cur && inTrans && cur.transIn > 0) {
        const p = Math.min(1, Math.max(0, (t - cur.start) / cur.transIn));
        const type = cur.clip.transition?.type ?? "fade";
        if (active) {
          if (type === "slideleft" || type === "wipeleft") transform = `translateX(${(1 - p) * box.w}px)`;
          else if (type === "slideup") transform = `translateY(${(1 - p) * box.h}px)`;
          else if (type === "zoomin") { opacity = p; transform = `scale(${1.3 - 0.3 * p})`; }
          else if (type === "fadeblack" || type === "fadewhite") opacity = p < 0.5 ? 0 : (p - 0.5) * 2;
          else opacity = p;
        } else if (type === "fadeblack" || type === "fadewhite") opacity = p < 0.5 ? 1 - p * 2 : 0;
      }
      el.style.visibility = active || pl === inTrans ? "visible" : "hidden";
      el.style.opacity = String(opacity);
      el.style.transform = transform;
      el.style.zIndex = active ? "2" : "1";
      if (isImg) return;
      const local = Math.min(c.out, Math.max(c.in, c.in + (t - pl.start)));
      v.volume = Math.max(0, Math.min(1, c.volume * (active ? 1 : 1 - opacity)));
      const shouldPlay = playing && (active || pl === inTrans) && t >= pl.start;
      if (shouldPlay) {
        if (Math.abs(v.currentTime - local) > 0.25) v.currentTime = local;
        if (v.paused) void v.play().catch(() => {});
      } else {
        if (!v.paused) v.pause();
        const target = t < pl.start ? c.in : local;
        if (Math.abs(v.currentTime - target) > 0.04 && v.readyState >= 1) v.currentTime = target;
      }
    });

    // media audio clips (music / uploaded sfx)
    for (const c of [...project.timeline.music, ...project.timeline.sfx]) {
      if (c.source.type !== "media") continue;
      const el = audioEls.current.get(c.id);
      if (!el) continue;
      const inside = t >= c.start && t < c.end;
      if (playing && inside) {
        const local = c.offset + (t - c.start);
        if (Math.abs(el.currentTime - local) > 0.3) el.currentTime = local;
        const fi = c.fadeIn > 0 ? Math.min(1, (t - c.start) / c.fadeIn) : 1;
        const fo = c.fadeOut > 0 ? Math.min(1, (c.end - t) / c.fadeOut) : 1;
        el.volume = Math.max(0, Math.min(1, c.volume * fi * fo));
        if (el.paused) void el.play().catch(() => {});
      } else if (!el.paused) el.pause();
    }
    // synthesized sfx: fire when the playhead crosses their start
    if (playing) {
      for (const c of project.timeline.sfx) {
        if (c.source.type !== "synth" || fired.current.has(c.id)) continue;
        if (c.start >= lastT.current - 0.001 && c.start < t + 0.001) {
          fired.current.add(c.id);
          playSfx(c.source.sfxId, c.volume);
        }
      }
    }
    lastT.current = t;
  });

  const isVertical = outH > outW;
  return (
    <div className="stage">
      <div className="stage-canvas" ref={canvasRef} onClick={() => studio.select(null)}>
        {layout.length === 0 ? (
          <div className="faint" style={{ textAlign: "center", maxWidth: 320 }}>
            {project.media.some((m) => m.status === "processing") ? "영상을 분석하고 있어요. 끝나면 AI가 편집 계획을 제안해요." : "타임라인이 비어 있어요. AI에게 편집을 요청하거나 오른쪽 '미디어' 탭에서 클립을 추가하세요."}
          </div>
        ) : (
          <div className="frame" style={{ width: box.w, height: box.h }}>
            {[0, 1].map((s) => (
              <div key={s}>
                <video ref={vids[s]} playsInline muted={false} preload="auto" style={{ visibility: "hidden" }} />
                <img ref={imgs[s]} className="layer" alt="" style={{ visibility: "hidden" }} />
              </div>
            ))}
            <div style={{ position: "absolute", inset: 0, zIndex: 3 }}>
              <CaptionOverlay project={project} t={t} outW={outW} outH={outH} scale={scale} />
            </div>
            {guides && (
              <div className="guide" style={{ zIndex: 4 }}>
                <i style={{ left: "5%", right: "5%", top: "5%", bottom: "5%" }} />
                <i style={{ left: "33.33%", top: 0, bottom: 0, borderWidth: "0 0 0 1px" }} />
                <i style={{ left: "66.66%", top: 0, bottom: 0, borderWidth: "0 0 0 1px" }} />
                <i style={{ top: "33.33%", left: 0, right: 0, borderWidth: "1px 0 0 0" }} />
                <i style={{ top: "66.66%", left: 0, right: 0, borderWidth: "1px 0 0 0" }} />
                {isVertical && <i style={{ left: 0, right: "18%", bottom: 0, height: "20%", borderColor: "rgba(255,138,91,.8)" }} title="쇼츠 UI 영역" />}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="stage-bar">
        <button className="btn icon dark" aria-label={playing ? "일시정지" : "재생"} onClick={() => transport.setPlaying(!playing)} disabled={!layout.length}>{playing ? <IPause /> : <IPlay />}</button>
        <span className="num" style={{ fontSize: 13 }}>{fmtTime(t)} <span className="faint">/ {fmtTime(total)}</span></span>
        <span className="grow" />
        <select className="select" style={{ height: 28, fontSize: 12.5 }} value={project.output.aspect} aria-label="화면 비율" onChange={(e) => studio.command("화면 비율 변경", [{ op: "set_output", aspect: e.target.value as "9:16" }])}>
          <option value="9:16">9:16 세로</option>
          <option value="16:9">16:9 가로</option>
          <option value="1:1">1:1</option>
          <option value="4:5">4:5</option>
          <option value="source">원본 비율</option>
        </select>
        <button className={`btn icon sm ${guides ? "on" : ""}`} aria-pressed={guides} aria-label="크롭 가이드" title="크롭·세이프 영역 가이드" onClick={() => setGuides((g) => !g)}><ICrop size={15} /></button>
        <span className="badge" title="미리보기는 저용량 프록시 영상을 사용합니다. 최종 렌더링은 원본을 사용합니다.">프록시 미리보기</span>
      </div>
    </div>
  );
}

export type { VideoClip };
