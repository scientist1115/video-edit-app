"use client";
import type { Project, VideoClip, Transition } from "@/lib/types";
import { COLOR_PRESETS, defaultGrade } from "@/lib/color";
import { studio, transport } from "@/lib/client/store";
import { fmtTime, layoutVideo } from "@/lib/timeline";
import { uid } from "@/lib/id";

const TRANSITIONS: { id: Transition["type"]; name: string }[] = [
  { id: "cut", name: "컷" }, { id: "fade", name: "페이드" }, { id: "dissolve", name: "디졸브" }, { id: "fadeblack", name: "검정 페이드" }, { id: "fadewhite", name: "흰색 페이드" },
  { id: "slideleft", name: "왼쪽 슬라이드" }, { id: "slideup", name: "위로 슬라이드" }, { id: "wipeleft", name: "와이프" }, { id: "zoomin", name: "줌 인" },
];

export default function ClipPanel({ project }: { project: Project }) {
  const sel = studio.state.selection;
  const clip = sel?.type === "clip" ? project.timeline.video.find((c) => c.id === sel.id) : undefined;
  if (!clip) {
    return (
      <div className="panel">
        <p className="muted" style={{ margin: 0 }}>타임라인에서 영상 클립을 선택하면 구간, 확대·크롭, 색감, 전환, 소리를 바꿀 수 있어요.</p>
        <label className="field"><span>모든 클립 색감</span>
          <select className="select" value="" onChange={(e) => e.target.value && studio.command("색감 변경", [{ op: "set_color", target: "all", preset: e.target.value }])}>
            <option value="">선택</option>
            {COLOR_PRESETS.map((c) => <option key={c.id} value={c.id}>{c.name}: {c.description}</option>)}
          </select>
        </label>
      </div>
    );
  }
  const m = project.media.find((x) => x.id === clip.mediaId);
  const index = project.timeline.video.findIndex((c) => c.id === clip.id);
  const set = (label: string, fn: (c: VideoClip) => void, key?: string) => studio.edit(label, (p) => { const c = p.timeline.video.find((x) => x.id === clip.id); if (c) fn(c); }, key);
  const dur = m?.kind === "image" ? 3600 : m?.meta?.duration ?? clip.out;

  return (
    <div className="panel">
      <div className="row"><strong className="grow">{index + 1}번 클립</strong><span className="faint" style={{ fontSize: 12 }}>{m?.name}</span></div>
      <div className="row">
        <label className="field grow"><span>원본 시작</span><input className="input num" type="number" step={0.1} min={0} max={dur} value={clip.in.toFixed(2)} onChange={(e) => set("클립 구간", (c) => { c.in = Math.min(c.out - 0.1, Math.max(0, Number(e.target.value))); }, `in-${clip.id}`)} /></label>
        <label className="field grow"><span>원본 끝</span><input className="input num" type="number" step={0.1} min={0} max={dur} value={clip.out.toFixed(2)} onChange={(e) => set("클립 구간", (c) => { c.out = Math.max(c.in + 0.1, Math.min(dur, Number(e.target.value))); }, `out-${clip.id}`)} /></label>
      </div>
      <div className="faint num" style={{ fontSize: 12 }}>길이 {fmtTime(clip.out - clip.in)}</div>

      <span className="label">확대·크롭</span>
      <label className="field"><span>확대 {clip.zoom.toFixed(2)}×</span><input className="range" type="range" min={1} max={3} step={0.01} value={clip.zoom} onChange={(e) => set("확대", (c) => { c.zoom = Number(e.target.value); }, `z-${clip.id}`)} /></label>
      <label className="field"><span>가로 초점</span><input className="range" type="range" min={0} max={1} step={0.01} value={clip.focusX} onChange={(e) => set("크롭 위치", (c) => { c.focusX = Number(e.target.value); }, `fx-${clip.id}`)} /></label>
      <label className="field"><span>세로 초점</span><input className="range" type="range" min={0} max={1} step={0.01} value={clip.focusY} onChange={(e) => set("크롭 위치", (c) => { c.focusY = Number(e.target.value); }, `fy-${clip.id}`)} /></label>

      <span className="label">색감</span>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {COLOR_PRESETS.map((c) => <button key={c.id} className={`chip ${clip.color.preset === c.id ? "on" : ""}`} title={c.description} onClick={() => set("색감 변경", (x) => { x.color = defaultGrade(c.id); })}>{c.name}</button>)}
      </div>
      <label className="field"><span>밝기 {clip.color.brightness.toFixed(2)}</span><input className="range" type="range" min={-0.4} max={0.4} step={0.01} value={clip.color.brightness} onChange={(e) => set("밝기", (c) => { c.color.brightness = Number(e.target.value); }, `b-${clip.id}`)} /></label>
      <label className="field"><span>대비 {clip.color.contrast.toFixed(2)}</span><input className="range" type="range" min={0.5} max={1.6} step={0.01} value={clip.color.contrast} onChange={(e) => set("대비", (c) => { c.color.contrast = Number(e.target.value); }, `c-${clip.id}`)} /></label>
      <label className="field"><span>채도 {clip.color.saturation.toFixed(2)}</span><input className="range" type="range" min={0} max={2} step={0.01} value={clip.color.saturation} onChange={(e) => set("채도", (c) => { c.color.saturation = Number(e.target.value); }, `s-${clip.id}`)} /></label>
      <label className="field"><span>색온도 {clip.color.temperature.toFixed(2)}</span><input className="range" type="range" min={-0.6} max={0.6} step={0.01} value={clip.color.temperature} onChange={(e) => set("색온도", (c) => { c.color.temperature = Number(e.target.value); }, `t-${clip.id}`)} /></label>
      <button className="btn sm" onClick={() => studio.edit("색감 전체 적용", (p) => { p.timeline.video.forEach((c) => { c.color = { ...clip.color }; }); })}>이 색감을 모든 클립에</button>

      {index > 0 && (
        <>
          <span className="label">앞 클립에서 넘어오는 전환</span>
          <div className="row">
            <select className="select grow" value={clip.transition?.type ?? "cut"} onChange={(e) => set("전환 효과", (c) => { c.transition = { type: e.target.value as Transition["type"], duration: c.transition?.duration ?? 0.4 }; })}>
              {TRANSITIONS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input className="input num" style={{ width: 80 }} type="number" min={0.1} max={2} step={0.1} value={clip.transition?.duration ?? 0.4} onChange={(e) => set("전환 길이", (c) => { c.transition = { type: c.transition?.type ?? "fade", duration: Number(e.target.value) }; }, `tr-${clip.id}`)} aria-label="전환 길이(초)" />
          </div>
        </>
      )}
      <label className="field"><span>원본 소리 {Math.round(clip.volume * 100)}%</span><input className="range" type="range" min={0} max={1} step={0.01} value={clip.volume} onChange={(e) => set("클립 볼륨", (c) => { c.volume = Number(e.target.value); }, `v-${clip.id}`)} /></label>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn sm" onClick={() => { const pl = layoutVideo(project.timeline.video).find((l) => l.clip.id === clip.id); if (pl) transport.seek(pl.start); }}>클립 처음으로</button>
        <button className="btn sm" onClick={() => studio.edit("클립 복제", (p) => { const i = p.timeline.video.findIndex((c) => c.id === clip.id); p.timeline.video.splice(i + 1, 0, { ...structuredClone(clip), id: uid("c") }); })}>복제</button>
        <button className="btn sm" disabled={index === 0} onClick={() => studio.command("클립 이동", [{ op: "move_clip", clip: index, to: index - 1 }])}>앞으로</button>
        <button className="btn sm" disabled={index === project.timeline.video.length - 1} onClick={() => studio.command("클립 이동", [{ op: "move_clip", clip: index, to: index + 1 }])}>뒤로</button>
      </div>
    </div>
  );
}
