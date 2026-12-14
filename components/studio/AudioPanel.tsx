"use client";
import { useEffect, useRef, useState } from "react";
import type { Project, AudioClip } from "@/lib/types";
import { SFX } from "@/lib/sfxCatalog";
import { playSfx } from "@/lib/client/sfxSynth";
import { studio, useStudio, transport } from "@/lib/client/store";
import { api, fileUrl, fmtBytes } from "@/lib/client/api";
import { fmtTime, timelineDuration } from "@/lib/timeline";
import { IPlay, IPause, IStar, ITrash, IPlus, IFolder, IFile } from "../icons";

const AUDIO_RE = /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|aiff?)$/i;

export default function AudioPanel({ project }: { project: Project }) {
  const sel = studio.state.selection;
  const clip = sel && (sel.type === "music" || sel.type === "sfx") ? [...project.timeline.music, ...project.timeline.sfx].find((c) => c.id === sel.id) : undefined;
  return (
    <div className="panel">
      {clip && <ClipProps clip={clip} track={sel!.type as "music" | "sfx"} project={project} />}
      <SfxLibrary project={project} />
      <hr className="divider" />
      <MusicLibrary project={project} />
    </div>
  );
}

function ClipProps({ clip, track, project }: { clip: AudioClip; track: "music" | "sfx"; project: Project }) {
  const set = (label: string, fn: (c: AudioClip) => void, key?: string) => studio.edit(label, (p) => { const c = p.timeline[track].find((x) => x.id === clip.id); if (c) { fn(c); c.auto = false; } }, key);
  const m = clip.source.type === "media" ? project.media.find((x) => x.id === (clip.source as { mediaId: string }).mediaId) : undefined;
  const preview = () => {
    if (clip.source.type === "synth") playSfx(clip.source.sfxId, clip.volume);
    else { transport.seek(clip.start); transport.setPlaying(true); }
  };
  return (
    <div className="card" style={{ gap: 12 }}>
      <div className="row"><strong className="grow">{clip.label ?? m?.name}</strong><button className="btn icon sm" aria-label="미리듣기" onClick={preview}><IPlay size={14} /></button><button className="btn icon sm danger" aria-label="삭제" onClick={() => { studio.edit("오디오 삭제", (p) => { p.timeline[track] = p.timeline[track].filter((c) => c.id !== clip.id); }); studio.select(null); }}><ITrash size={14} /></button></div>
      <div className="row">
        <label className="field grow"><span>시작</span><input className="input num" type="number" step={0.1} min={0} value={clip.start.toFixed(2)} onChange={(e) => set("오디오 시간", (c) => { const len = c.end - c.start; c.start = Math.max(0, Number(e.target.value)); c.end = c.start + len; }, `a-${clip.id}`)} /></label>
        <label className="field grow"><span>끝</span><input className="input num" type="number" step={0.1} value={clip.end.toFixed(2)} onChange={(e) => set("오디오 시간", (c) => { c.end = Math.max(c.start + 0.1, Number(e.target.value)); }, `a-${clip.id}`)} /></label>
      </div>
      <label className="field"><span>볼륨 {Math.round(clip.volume * 100)}%</span><input className="range" type="range" min={0} max={1} step={0.01} value={clip.volume} onChange={(e) => set("볼륨", (c) => { c.volume = Number(e.target.value); }, `v-${clip.id}`)} /></label>
      {track === "music" && (
        <>
          <label className="field"><span>시작 오프셋 (음악의 {clip.offset.toFixed(1)}초부터)</span><input className="range" type="range" min={0} max={Math.max(0, (m?.meta?.duration ?? 0) - 1)} step={0.1} value={clip.offset} onChange={(e) => set("음악 오프셋", (c) => { c.offset = Number(e.target.value); }, `o-${clip.id}`)} /></label>
          <div className="row">
            <label className="field grow"><span>페이드 인 {clip.fadeIn.toFixed(1)}초</span><input className="range" type="range" min={0} max={5} step={0.1} value={clip.fadeIn} onChange={(e) => set("페이드", (c) => { c.fadeIn = Number(e.target.value); }, `fi-${clip.id}`)} /></label>
            <label className="field grow"><span>페이드 아웃 {clip.fadeOut.toFixed(1)}초</span><input className="range" type="range" min={0} max={5} step={0.1} value={clip.fadeOut} onChange={(e) => set("페이드", (c) => { c.fadeOut = Number(e.target.value); }, `fo-${clip.id}`)} /></label>
          </div>
        </>
      )}
    </div>
  );
}

function SfxLibrary({ project }: { project: Project }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const add = (sfxId: string) => studio.command("효과음 추가", [{ op: "add_sfx", sfxId, at: Math.round(transport.time * 100) / 100, volume: 0.8 }]);
  const uploadSfx = async (files: FileList | null) => {
    const list = Array.from(files ?? []).filter((f) => AUDIO_RE.test(f.name) || f.type.startsWith("audio/"));
    if (!list.length) return;
    const res = await studio.upload(list, "project");
    studio.toast("효과음 파일을 분석하는 중이에요. 준비되면 아래 목록에 나타나요.");
    void res;
  };
  const customs = project.media.filter((m) => m.kind === "audio" && !m.libraryId);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className="row"><strong className="grow">효과음</strong>
        <label className="row" style={{ fontSize: 12.5 }}><input type="checkbox" checked={project.output.autoSfx} onChange={(e) => studio.command("Auto-SFX", [{ op: "set_auto_sfx", enabled: e.target.checked }])} />Auto-SFX</label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        {SFX.map((s) => (
          <div key={s.id} className="row" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "4px 4px 4px 10px" }} title={s.description}>
            <span className="grow" style={{ fontWeight: 500 }}>{s.name}</span>
            <button className="btn icon sm ghost" aria-label={`${s.name} 듣기`} onClick={() => playSfx(s.id, 0.8)}><IPlay size={13} /></button>
            <button className="btn icon sm ghost" aria-label={`${s.name} 재생 헤드에 추가`} onClick={() => add(s.id)}><IPlus size={13} /></button>
          </div>
        ))}
      </div>
      {customs.length > 0 && (
        <div style={{ display: "grid", gap: 4 }}>
          <span className="label">내 효과음·오디오 파일</span>
          {customs.map((m) => (
            <div key={m.id} className="row">
              <span className="grow" style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</span>
              <span className="faint num" style={{ fontSize: 11 }}>{m.status === "ready" ? fmtTime(m.meta?.duration ?? 0) : "분석 중"}</span>
              <button className="btn sm" disabled={m.status !== "ready"} onClick={() => studio.command("효과음 추가", [{ op: "add_sfx", mediaId: m.id, at: transport.time, volume: 0.8 }])}>효과음으로</button>
              <button className="btn sm" disabled={m.status !== "ready"} onClick={() => studio.command("음악 추가", [{ op: "add_music", mediaId: m.id, start: transport.time, offset: 0, volume: 0.35, fadeIn: 1, fadeOut: 1.5 }])}>음악으로</button>
            </div>
          ))}
        </div>
      )}
      <button className="btn sm" onClick={() => fileRef.current?.click()}><IFile size={14} /> 효과음 파일 올리기</button>
      <input ref={fileRef} type="file" accept="audio/*" multiple hidden onChange={(e) => { void uploadSfx(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

function MusicLibrary({ project }: { project: Project }) {
  const tracks = useStudio((s) => s.library);
  const [rights, setRights] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const uploads = useStudio((s) => s.uploads);
  const libUploads = uploads.filter((u) => AUDIO_RE.test(u.name) && u.state !== "done");

  useEffect(() => { folderRef.current?.setAttribute("webkitdirectory", ""); }, []);
  useEffect(() => {
    const busy = tracks.some((t) => t.status === "processing");
    if (!busy) return;
    const id = setInterval(() => void studio.refreshLibrary(), 2000);
    return () => clearInterval(id);
  }, [tracks]);
  useEffect(() => () => audio.current?.pause(), []);

  const importFiles = (files: FileList | null) => {
    if (!rights) { studio.toast("가져오는 음악을 사용할 권리가 있는지 먼저 확인해 주세요.", "error"); return; }
    const list = Array.from(files ?? []).filter((f) => AUDIO_RE.test(f.name));
    if (!list.length) { studio.toast("MP3, WAV, M4A, AAC, OGG, FLAC 파일을 찾지 못했어요.", "error"); return; }
    void studio.upload(list, "library", true);
  };
  const toggle = (id: string, file: string) => {
    if (playing === id) { audio.current?.pause(); setPlaying(null); return; }
    audio.current?.pause();
    audio.current = new Audio(fileUrl(file));
    audio.current.volume = 0.8;
    void audio.current.play();
    audio.current.onended = () => setPlaying(null);
    setPlaying(id);
  };
  const addToProject = async (trackId: string) => {
    const { media } = await api.linkTrack(project.id, trackId);
    await studio.refreshJobs();
    const total = timelineDuration(studio.state.project!.timeline);
    studio.command("배경음악 추가", [{ op: "add_music", mediaId: media.id, start: total > 0 ? 0 : transport.time, offset: 0, volume: 0.35, fadeIn: 1, fadeOut: 1.5 }]);
  };

  const shown = tracks.filter((t) => !filter || t.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className="row"><strong className="grow">음악 라이브러리</strong><button className="btn sm" onClick={() => void studio.sendChat({ text: "음악 라이브러리에서 이 영상 분위기에 어울리는 배경음악을 골라서 넣어줘" })} disabled={!tracks.length}>AI 추천</button></div>
      <label className="row" style={{ fontSize: 12.5, alignItems: "flex-start" }}><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} style={{ marginTop: 3 }} /><span>가져오는 음악을 영상에 사용할 권리(직접 만든 곡, 구매·라이선스, 저작권 free)가 있어요.</span></label>
      <div className="row">
        <button className="btn sm grow" onClick={() => fileRef.current?.click()}><IFile size={14} /> 파일 선택</button>
        <button className="btn sm grow" onClick={() => folderRef.current?.click()}><IFolder size={14} /> 폴더 가져오기</button>
      </div>
      <input ref={fileRef} type="file" multiple accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*" hidden onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }} />
      <input ref={folderRef} type="file" multiple hidden onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }} />
      {libUploads.map((u) => <div key={u.key} style={{ display: "grid", gap: 3 }}><span className="faint" style={{ fontSize: 12 }}>{u.name}</span><span className="bar"><i style={{ width: `${(u.loaded / u.size) * 100}%` }} /></span></div>)}
      {tracks.length > 4 && <input className="input" placeholder="음악 검색" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      {tracks.length === 0 && <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>컴퓨터에 있는 음악 파일이나 폴더를 가져오면 AI가 분위기에 맞게 추천할 수 있어요.</p>}
      {shown.map((t) => (
        <div key={t.id} style={{ display: "grid", gridTemplateColumns: "28px 1fr auto", gap: 8, alignItems: "center", borderBottom: "1px solid var(--line)", paddingBottom: 6 }}>
          <button className="btn icon sm" aria-label={playing === t.id ? "정지" : "미리듣기"} onClick={() => toggle(t.id, t.file)} disabled={t.status !== "ready"}>{playing === t.id ? <IPause size={13} /> : <IPlay size={13} />}</button>
          <span style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</div>
            <div className="faint num" style={{ fontSize: 11 }}>
              {t.status === "processing" ? "분석 중" : t.status === "failed" ? "분석 실패" : `${fmtTime(t.duration, false)} ${t.format.toUpperCase()} ${fmtBytes(t.size)}${t.features?.tempo ? ` ${t.features.tempo}BPM` : ""}${t.features ? ` 에너지 ${Math.round(t.features.energy * 100)}` : ""}`}
            </div>
          </span>
          <span className="row" style={{ gap: 2 }}>
            <button className="btn icon sm ghost" aria-label="즐겨찾기" aria-pressed={t.favorite} style={{ color: t.favorite ? "var(--orange)" : undefined }} onClick={() => void api.updateTrack(t.id, { favorite: !t.favorite }).then(() => studio.refreshLibrary())}><IStar size={14} /></button>
            <button className="btn icon sm ghost" aria-label="프로젝트에 추가" disabled={t.status !== "ready"} onClick={() => void addToProject(t.id)}><IPlus size={14} /></button>
            <button className="btn icon sm ghost" aria-label="라이브러리에서 삭제" onClick={() => { if (confirm(`'${t.name}'을(를) 라이브러리에서 삭제할까요?`)) void api.deleteTrack(t.id).then(() => studio.refreshLibrary()); }}><ITrash size={14} /></button>
          </span>
        </div>
      ))}
    </div>
  );
}
