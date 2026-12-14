"use client";
import type { Project, CaptionAnimation } from "@/lib/types";
import { animsByGroup, ANIM_BY_ID } from "@/lib/animations";
import { studio, transport } from "@/lib/client/store";
import { SFX_BY_ID } from "@/lib/sfxCatalog";
import { playSfx } from "@/lib/client/sfxSynth";

const GROUPS: { key: keyof Pick<CaptionAnimation, "in" | "out" | "emphasis" | "char">; label: string; group: "in" | "out" | "emphasis" | "char" }[] = [
  { key: "in", label: "등장", group: "in" },
  { key: "emphasis", label: "강조 (예능 모션)", group: "emphasis" },
  { key: "char", label: "글자 단위", group: "char" },
  { key: "out", label: "퇴장", group: "out" },
];

export default function MotionPanel({ project }: { project: Project }) {
  const sel = studio.state.selection;
  const cap = sel?.type === "caption" ? project.timeline.captions.find((c) => c.id === sel.id) : undefined;
  if (!cap) return <div className="panel"><p className="muted" style={{ margin: 0 }}>모션을 바꿀 자막을 타임라인이나 미리보기에서 선택하세요.</p></div>;
  const a = cap.animation;
  const set = (patch: Partial<CaptionAnimation>, key?: string) => studio.edit("자막 모션", (p) => { const c = p.timeline.captions.find((x) => x.id === cap.id); if (c) c.animation = { ...c.animation, ...patch }; }, key);

  return (
    <div className="panel" onMouseLeave={() => studio.setMotionPreview(null)}>
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>마우스를 올리면 가운데 화면에서 반복 재생돼요. 같은 모션 정의가 최종 렌더링(ASS)에도 그대로 쓰여요.</p>
      {GROUPS.map((g) => (
        <div key={g.key} style={{ display: "grid", gap: 6 }}>
          <span className="label">{g.label}</span>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            <button className={`chip ${a[g.key] === "none" ? "on" : ""}`} onClick={() => set({ [g.key]: "none" })} onMouseEnter={() => studio.setMotionPreview({ ...a, [g.key]: "none" })}>없음</button>
            {animsByGroup(g.group).map((def) => (
              <button key={def.id} className={`chip ${a[g.key] === def.id ? "on" : ""}`}
                onMouseEnter={() => studio.setMotionPreview({ ...a, [g.key]: def.id })}
                onClick={() => { set({ [g.key]: def.id }); if (project.output.autoSfx && def.sfx) playSfx(def.sfx, 0.5); }}
                title={def.sfx ? `Auto-SFX: ${SFX_BY_ID.get(def.sfx)?.name}` : undefined}>
                {def.name}{def.sfx && project.output.autoSfx ? <span className="faint" style={{ fontSize: 11 }}>{SFX_BY_ID.get(def.sfx)?.name}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label className="field"><span>속도 {a.duration.toFixed(1)}초</span><input className="range" type="range" min={0.2} max={1.5} step={0.05} value={a.duration} onChange={(e) => set({ duration: Number(e.target.value) }, `dur-${cap.id}`)} onMouseEnter={() => studio.setMotionPreview({ ...a })} /></label>
      <label className="row"><input type="checkbox" checked={a.loop} onChange={(e) => set({ loop: e.target.checked })} /> 강조·웨이브 모션 반복</label>
      <div className="row">
        <button className="btn sm" onClick={() => { studio.setMotionPreview(null); transport.seek(cap.start); transport.setPlaying(true); }}>영상과 함께 재생</button>
        <span className="faint" style={{ fontSize: 12 }}>{ANIM_BY_ID.get(a.in)?.name ?? "등장 없음"}, {ANIM_BY_ID.get(a.out)?.name ?? "퇴장 없음"}</span>
      </div>
      <hr className="divider" />
      <label className="row"><input type="checkbox" checked={project.output.autoSfx} onChange={(e) => studio.command("Auto-SFX", [{ op: "set_auto_sfx", enabled: e.target.checked }])} /> Auto-SFX: 자막 모션에 맞는 효과음 자동 연결</label>
    </div>
  );
}
