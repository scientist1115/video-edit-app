"use client";
import { useState } from "react";
import type { Project, OutputSettings } from "@/lib/types";
import { studio, useStudio } from "@/lib/client/store";
import { api, fileUrl, fmtBytes } from "@/lib/client/api";
import { renderSfxWav } from "@/lib/client/sfxSynth";
import { timelineDuration } from "@/lib/timeline";
import { JobRow } from "./MediaPanel";
import { IX, IDownload } from "../icons";

export default function ExportModal({ project, onClose }: { project: Project; onClose: () => void }) {
  const jobs = useStudio((s) => s.jobs);
  const system = useStudio((s) => s.system);
  const [out, setOut] = useState<OutputSettings>(project.output);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const total = timelineDuration(project.timeline);

  const start = async () => {
    setBusy(true);
    try {
      await studio.flushSave();
      // make sure every synthesized SFX exists on the server as the exact sound previewed
      const ids = [...new Set(project.timeline.sfx.filter((s) => s.source.type === "synth").map((s) => (s.source as { sfxId: string }).sfxId))];
      for (const id of ids) {
        const { exists } = await api.sfxExists(id);
        if (!exists) { setStep(`효과음 준비 중: ${id}`); await api.putSfx(id, await renderSfxWav(id)); }
      }
      setStep("렌더링 작업 등록 중");
      await api.render(project.id, { aspect: out.aspect, quality: out.quality, fps: out.fps, loudnorm: out.loudnorm });
      await studio.refreshJobs();
      setStep("");
    } catch (e) {
      studio.toast(`렌더링을 시작하지 못했어요: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="내보내기" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><strong className="grow">렌더링 및 내보내기</strong><button className="btn icon sm ghost" aria-label="닫기" onClick={onClose}><IX /></button></div>
        <div className="scroll" style={{ padding: 16, display: "grid", gap: 16, alignContent: "start" }}>
          {system && !system.ffmpeg.ok && <div className="badge err" style={{ height: "auto", padding: 8, whiteSpace: "normal" }}>FFmpeg를 찾을 수 없어요: {system.ffmpeg.error}</div>}
          {system?.ffmpeg.ok && !system.ffmpeg.libass && <div className="badge warn" style={{ height: "auto", padding: 8, whiteSpace: "normal" }}>이 FFmpeg에는 자막 렌더러(libass)가 없어요. 자막이 있으면 렌더링이 실패해요. brew install ffmpeg 후 다시 시작하세요.</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <label className="field"><span>화면 비율</span>
              <select className="select" value={out.aspect} onChange={(e) => setOut({ ...out, aspect: e.target.value as OutputSettings["aspect"] })}>
                <option value="9:16">9:16 세로</option><option value="16:9">16:9 가로</option><option value="1:1">1:1</option><option value="4:5">4:5</option><option value="source">원본 비율</option>
              </select></label>
            <label className="field"><span>화질</span>
              <select className="select" value={out.quality} onChange={(e) => setOut({ ...out, quality: e.target.value as OutputSettings["quality"] })}>
                <option value="draft">초안 (720p, 빠름)</option><option value="standard">표준 (1080p)</option><option value="high">고화질 (1080p, 높은 비트레이트)</option>
              </select></label>
            <label className="field"><span>프레임</span>
              <select className="select" value={out.fps} onChange={(e) => setOut({ ...out, fps: Number(e.target.value) })}>
                {[24, 25, 30, 60].map((f) => <option key={f} value={f}>{f}fps</option>)}
              </select></label>
          </div>
          <label className="row" style={{ fontSize: 13 }}><input type="checkbox" checked={out.loudnorm} onChange={(e) => setOut({ ...out, loudnorm: e.target.checked })} /> 소리 크기 자동 맞춤 (-14 LUFS, 쇼츠·유튜브 기준)</label>
          <div className="row">
            <span className="grow muted" style={{ fontSize: 12.5 }}>길이 {total.toFixed(1)}초, 클립 {project.timeline.video.length}개, 자막 {project.timeline.captions.length}개. 원본 파일로 서버에서 렌더링해요.</span>
            <button className="btn export" disabled={busy || !project.timeline.video.length} onClick={() => void start()}>{busy ? step || "준비 중" : "렌더링 시작"}</button>
          </div>
          <hr className="divider" />
          <strong style={{ fontSize: 13 }}>결과물</strong>
          {project.renders.length === 0 && <span className="faint">렌더링한 영상이 여기에 저장돼요. 브라우저를 닫아도 서버에서 계속 진행돼요.</span>}
          {project.renders.map((r) => {
            const job = jobs.find((j) => j.id === r.jobId);
            return (
              <div key={r.id} className="card" style={{ gap: 8 }}>
                <div className="row" style={{ fontSize: 12.5 }}>
                  <span className="grow">{new Date(r.createdAt).toLocaleString("ko-KR")}, {r.settings.width}×{r.settings.height} {r.settings.fps}fps</span>
                  {r.status === "done" && r.file && <a className="btn sm" href={`${fileUrl(r.file)}?download=${encodeURIComponent(project.name)}.mp4`}><IDownload size={14} /> 다운로드{r.size ? ` (${fmtBytes(r.size)})` : ""}</a>}
                </div>
                {job && r.status !== "done" && <JobRow job={job} />}
                {!job && r.status !== "done" && <span className="badge">{r.status}{r.error ? `: ${r.error}` : ""}</span>}
                {r.status === "done" && r.file && <video src={fileUrl(r.file)} controls playsInline style={{ width: "100%", maxHeight: 360, background: "#000", borderRadius: 8 }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
