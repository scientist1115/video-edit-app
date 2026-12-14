// Edit engine: applies validated edit commands to a project's timeline.
// Pure & deterministic — runs on the server for AI edits and in the browser
// for undo/redo-able manual edits. Each command reports what it changed so
// the chat can show step-by-step progress.
import type { Project, VideoClip, AudioClip, Timeline, CaptionAnimation } from "./types";
import type { EditCommand } from "./schema";
import { uid } from "./id";
import { defaultGrade, COLOR_PRESETS } from "./color";
import { layoutVideo, clipDuration, timelineDuration } from "./timeline";
import { defaultCaption, textToDoc, docToPlainText } from "./captionLayout";
import { getPreset, PRESET_BY_ID } from "./presets";
import { ANIM_BY_ID } from "./animations";
import { SFX_BY_ID } from "./sfxCatalog";
import { outputSize } from "./framing";

export interface ApplyResult {
  applied: { op: string; summary: string }[];
  errors: { op: string; error: string }[];
}

const LONG_EDGE = { draft: 1280, standard: 1920, high: 1920 } as const;

export function applyOutputSize(p: Project) {
  const firstVideo = p.media.find((m) => m.kind === "video" && m.meta?.width);
  const sw = firstVideo?.meta?.width ?? 1920, sh = firstVideo?.meta?.height ?? 1080;
  const { width, height } = outputSize(p.output.aspect, sw, sh, LONG_EDGE[p.output.quality]);
  p.output.width = width;
  p.output.height = height;
}

function findClip(tl: Timeline, ref: string | number): number {
  if (typeof ref === "number") return ref < tl.video.length ? ref : -1;
  const i = tl.video.findIndex((c) => c.id === ref);
  if (i >= 0) return i;
  const n = Number(ref);
  return Number.isInteger(n) && n < tl.video.length ? n : -1;
}
function findCaption(tl: Timeline, ref: string | number): number {
  if (typeof ref === "number") return ref < tl.captions.length ? ref : -1;
  const i = tl.captions.findIndex((c) => c.id === ref);
  if (i >= 0) return i;
  const n = Number(ref);
  return Number.isInteger(n) && n < tl.captions.length ? n : -1;
}

function mergeAnim(base: CaptionAnimation, patch?: Partial<CaptionAnimation>): CaptionAnimation {
  const a = { ...base, ...(patch ?? {}) };
  for (const k of ["in", "out", "emphasis", "char"] as const) if (a[k] !== "none" && !ANIM_BY_ID.has(a[k])) a[k] = base[k];
  a.duration = Math.min(1.5, Math.max(0.2, a.duration));
  return a;
}

function posY(p: "top" | "center" | "bottom" | number | undefined, fallback: number) {
  if (p === undefined) return fallback;
  if (typeof p === "number") return p;
  return p === "top" ? 0.16 : p === "center" ? 0.5 : 0.8;
}

/** Map a source-time range of a media file to timeline time via current clips. */
export function sourceToTimeline(tl: Timeline, mediaId: string, start: number, end: number): { start: number; end: number } | null {
  for (const pl of layoutVideo(tl.video)) {
    const c = pl.clip;
    if (c.mediaId !== mediaId) continue;
    const s = Math.max(start, c.in), e = Math.min(end, c.out);
    if (e - s > 0.05) return { start: pl.start + (s - c.in), end: pl.start + (e - c.in) };
  }
  return null;
}

function splitText(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) { out.push(cur); cur = w; }
    else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out;
}

export function applyCommands(p: Project, commands: EditCommand[]): ApplyResult {
  const res: ApplyResult = { applied: [], errors: [] };
  const tl = p.timeline;
  const ok = (op: string, summary: string) => res.applied.push({ op, summary });
  const fail = (op: string, error: string) => res.errors.push({ op, error });

  for (const cmd of commands) {
    try {
      switch (cmd.op) {
        case "set_output": {
          if (cmd.aspect) p.output.aspect = cmd.aspect;
          if (cmd.fps) p.output.fps = Math.round(cmd.fps);
          if (cmd.quality) p.output.quality = cmd.quality;
          applyOutputSize(p);
          ok(cmd.op, `출력 형식 ${p.output.aspect}, ${p.output.width}×${p.output.height}, ${p.output.fps}fps`);
          break;
        }
        case "clear": {
          for (const t of cmd.tracks) tl[t] = [];
          ok(cmd.op, `${cmd.tracks.join(", ")} 트랙 비움`);
          break;
        }
        case "add_clip": {
          const m = p.media.find((x) => x.id === cmd.mediaId && (x.kind === "video" || x.kind === "image"));
          if (!m) { fail(cmd.op, `영상 ${cmd.mediaId}을(를) 찾을 수 없음`); break; }
          const dur = m.meta?.duration || (m.kind === "image" ? 3600 : 0);
          const inT = Math.max(0, Math.min(cmd.in, dur));
          const outT = Math.max(inT + 0.1, Math.min(cmd.out, dur || cmd.out));
          if (outT - inT < 0.1) { fail(cmd.op, "구간이 너무 짧음"); break; }
          const clip: VideoClip = {
            id: uid("c"),
            mediaId: m.id,
            in: inT,
            out: outT,
            zoom: cmd.zoom ?? 1,
            focusX: cmd.focusX ?? 0.5,
            focusY: cmd.focusY ?? 0.5,
            volume: cmd.volume ?? 1,
            transition: cmd.transition,
            color: defaultGrade(cmd.color && COLOR_PRESETS.some((c) => c.id === cmd.color) ? cmd.color : tl.video[0]?.color.preset ?? "natural"),
            label: cmd.label,
          };
          const idx = cmd.index === undefined ? tl.video.length : Math.min(cmd.index, tl.video.length);
          tl.video.splice(idx, 0, clip);
          ok(cmd.op, `${m.name} ${inT.toFixed(1)}–${outT.toFixed(1)}초 구간을 ${idx + 1}번째에 배치${cmd.label ? ` (${cmd.label})` : ""}`);
          break;
        }
        case "update_clip": {
          const i = findClip(tl, cmd.clip);
          if (i < 0) { fail(cmd.op, `클립 ${cmd.clip} 없음`); break; }
          const c = tl.video[i];
          const m = p.media.find((x) => x.id === c.mediaId);
          const dur = m?.meta?.duration ?? c.out;
          if (cmd.in !== undefined) c.in = Math.max(0, Math.min(cmd.in, dur - 0.1));
          if (cmd.out !== undefined) c.out = Math.max(c.in + 0.1, Math.min(cmd.out, dur));
          if (cmd.zoom !== undefined) c.zoom = cmd.zoom;
          if (cmd.focusX !== undefined) c.focusX = cmd.focusX;
          if (cmd.focusY !== undefined) c.focusY = cmd.focusY;
          if (cmd.volume !== undefined) c.volume = cmd.volume;
          if (cmd.transition) c.transition = cmd.transition;
          if (cmd.label !== undefined) c.label = cmd.label;
          ok(cmd.op, `${i + 1}번 클립 수정`);
          break;
        }
        case "remove_clip": {
          const i = findClip(tl, cmd.clip);
          if (i < 0) { fail(cmd.op, `클립 ${cmd.clip} 없음`); break; }
          tl.video.splice(i, 1);
          ok(cmd.op, `${i + 1}번 클립 삭제`);
          break;
        }
        case "move_clip": {
          const i = findClip(tl, cmd.clip);
          if (i < 0) { fail(cmd.op, `클립 ${cmd.clip} 없음`); break; }
          const [c] = tl.video.splice(i, 1);
          tl.video.splice(Math.min(cmd.to, tl.video.length), 0, c);
          ok(cmd.op, `${i + 1}번 클립을 ${Math.min(cmd.to, tl.video.length - 1) + 1}번째로 이동`);
          break;
        }
        case "set_color": {
          const targets = cmd.target === "all" ? tl.video : [tl.video[findClip(tl, cmd.target)]].filter(Boolean);
          if (!targets.length) { fail(cmd.op, "대상 클립 없음"); break; }
          for (const c of targets) {
            if (cmd.preset && COLOR_PRESETS.some((x) => x.id === cmd.preset)) c.color = defaultGrade(cmd.preset);
            if (cmd.brightness !== undefined) c.color.brightness = cmd.brightness;
            if (cmd.contrast !== undefined) c.color.contrast = cmd.contrast;
            if (cmd.saturation !== undefined) c.color.saturation = cmd.saturation;
            if (cmd.temperature !== undefined) c.color.temperature = cmd.temperature;
          }
          ok(cmd.op, `색감 '${COLOR_PRESETS.find((x) => x.id === targets[0].color.preset)?.name ?? targets[0].color.preset}' 적용 (${targets.length}개 클립)`);
          break;
        }
        case "add_caption": {
          let range: { start: number; end: number } | null = null;
          if (cmd.source) range = sourceToTimeline(tl, cmd.source.mediaId, cmd.source.start, cmd.source.end);
          if (!range && cmd.start !== undefined) range = { start: cmd.start, end: cmd.end ?? cmd.start + 2 };
          if (!range) { fail(cmd.op, `'${cmd.text}' 자막의 시간을 정할 수 없음 (해당 구간이 타임라인에 없음)`); break; }
          const total = timelineDuration(tl) || range.end;
          range.start = Math.max(0, Math.min(range.start, total - 0.2));
          range.end = Math.max(range.start + 0.3, Math.min(range.end, total));
          const preset = getPreset(cmd.presetId && PRESET_BY_ID.has(cmd.presetId) ? cmd.presetId : tl.captions[tl.captions.length - 1]?.presetId);
          const cap = defaultCaption(uid("t"), range.start, range.end, cmd.text, preset.id);
          cap.doc = textToDoc(cmd.text, cmd.emphasis ?? [], preset.highlight);
          cap.animation = mergeAnim(preset.defaultAnimation, cmd.animation);
          cap.box.y = posY(cmd.position, preset.posY);
          if (cmd.sizeScale) cap.sizeScale = cmd.sizeScale;
          tl.captions.push(cap);
          tl.captions.sort((a, b) => a.start - b.start);
          ok(cmd.op, `자막 "${cmd.text}" ${range.start.toFixed(1)}–${range.end.toFixed(1)}초 (${preset.name})`);
          break;
        }
        case "update_caption": {
          const i = findCaption(tl, cmd.caption);
          if (i < 0) { fail(cmd.op, `자막 ${cmd.caption} 없음`); break; }
          const c = tl.captions[i];
          if (cmd.presetId && PRESET_BY_ID.has(cmd.presetId)) { c.presetId = cmd.presetId; c.animation = { ...getPreset(cmd.presetId).defaultAnimation }; }
          const preset = getPreset(c.presetId);
          if (cmd.text) c.doc = textToDoc(cmd.text, cmd.emphasis ?? [], preset.highlight);
          if (cmd.start !== undefined) c.start = cmd.start;
          if (cmd.end !== undefined) c.end = Math.max(c.start + 0.2, cmd.end);
          if (cmd.animation) c.animation = mergeAnim(c.animation, cmd.animation);
          if (cmd.position !== undefined) c.box.y = posY(cmd.position, c.box.y);
          if (cmd.sizeScale) c.sizeScale = cmd.sizeScale;
          ok(cmd.op, `${i + 1}번 자막 수정`);
          break;
        }
        case "remove_caption": {
          const i = findCaption(tl, cmd.caption);
          if (i < 0) { fail(cmd.op, `자막 ${cmd.caption} 없음`); break; }
          tl.captions.splice(i, 1);
          ok(cmd.op, `${i + 1}번 자막 삭제`);
          break;
        }
        case "style_all_captions": {
          if (!PRESET_BY_ID.has(cmd.presetId)) { fail(cmd.op, `프리셋 ${cmd.presetId} 없음`); break; }
          const preset = getPreset(cmd.presetId);
          for (const c of tl.captions) {
            c.presetId = preset.id;
            c.animation = mergeAnim(preset.defaultAnimation, cmd.animation);
            c.box.y = posY(cmd.position, preset.posY);
          }
          ok(cmd.op, `모든 자막에 '${preset.name}' 스타일 적용`);
          break;
        }
        case "auto_captions": {
          const preset = getPreset(cmd.presetId);
          let n = 0;
          for (const pl of layoutVideo(tl.video)) {
            const m = p.media.find((x) => x.id === pl.clip.mediaId);
            for (const seg of m?.analysis?.transcript ?? []) {
              const s = Math.max(seg.start, pl.clip.in), e = Math.min(seg.end, pl.clip.out);
              if (e - s < 0.3) continue;
              const parts = splitText(seg.text, cmd.maxChars);
              const span = (e - s) / parts.length;
              parts.forEach((txt, k) => {
                const st = pl.start + (s - pl.clip.in) + k * span;
                const cap = defaultCaption(uid("t"), st, st + span, txt, preset.id);
                cap.doc = textToDoc(txt, (cmd.emphasis ?? []).filter((w) => txt.includes(w)), preset.highlight);
                cap.animation = mergeAnim(preset.defaultAnimation, cmd.animation);
                cap.box.y = posY(cmd.position, preset.posY);
                tl.captions.push(cap);
                n++;
              });
            }
          }
          tl.captions.sort((a, b) => a.start - b.start);
          if (!n) fail(cmd.op, "음성 전사 결과가 없어 자동 자막을 만들 수 없음");
          else ok(cmd.op, `음성 전사로 자막 ${n}개 생성 (${preset.name})`);
          break;
        }
        case "add_music": {
          const m = p.media.find((x) => (cmd.mediaId && x.id === cmd.mediaId) || (cmd.trackId && x.libraryId === cmd.trackId));
          if (!m || m.kind !== "audio") { fail(cmd.op, `음악 ${cmd.trackId ?? cmd.mediaId}이(가) 프로젝트에 없음`); break; }
          const total = timelineDuration(tl);
          const srcLeft = (m.meta?.duration ?? total) - cmd.offset;
          const end = Math.min(cmd.end ?? total, cmd.start + srcLeft, total || cmd.start + srcLeft);
          if (end - cmd.start < 0.3) { fail(cmd.op, "음악 구간이 너무 짧음"); break; }
          const clip: AudioClip = { id: uid("a"), source: { type: "media", mediaId: m.id }, start: cmd.start, end, offset: cmd.offset, volume: cmd.volume, fadeIn: cmd.fadeIn, fadeOut: cmd.fadeOut, label: m.name };
          tl.music.push(clip);
          ok(cmd.op, `배경음악 '${m.name}' ${cmd.start.toFixed(1)}–${end.toFixed(1)}초, 볼륨 ${Math.round(cmd.volume * 100)}%`);
          break;
        }
        case "add_sfx": {
          if (cmd.sfxId) {
            const s = SFX_BY_ID.get(cmd.sfxId);
            if (!s) { fail(cmd.op, `효과음 ${cmd.sfxId} 없음`); break; }
            tl.sfx.push({ id: uid("s"), source: { type: "synth", sfxId: s.id }, start: cmd.at, end: cmd.at + (cmd.duration ?? s.duration), offset: 0, volume: cmd.volume, fadeIn: 0, fadeOut: 0, label: s.name });
            ok(cmd.op, `효과음 ${s.name} @ ${cmd.at.toFixed(1)}초`);
          } else {
            const m = p.media.find((x) => x.id === cmd.mediaId && x.kind === "audio");
            if (!m) { fail(cmd.op, "효과음 파일 없음"); break; }
            tl.sfx.push({ id: uid("s"), source: { type: "media", mediaId: m.id }, start: cmd.at, end: cmd.at + Math.min(cmd.duration ?? m.meta?.duration ?? 1, m.meta?.duration ?? 10), offset: 0, volume: cmd.volume, fadeIn: 0, fadeOut: 0, label: m.name });
            ok(cmd.op, `효과음 ${m.name} @ ${cmd.at.toFixed(1)}초`);
          }
          tl.sfx.sort((a, b) => a.start - b.start);
          break;
        }
        case "remove_audio": {
          const before = tl.music.length + tl.sfx.length;
          tl.music = tl.music.filter((c) => c.id !== cmd.clip);
          tl.sfx = tl.sfx.filter((c) => c.id !== cmd.clip);
          if (before === tl.music.length + tl.sfx.length) fail(cmd.op, "오디오 클립 없음");
          else ok(cmd.op, "오디오 클립 삭제");
          break;
        }
        case "set_clip_volume": {
          const targets = cmd.target === "all" ? tl.video : [tl.video[findClip(tl, cmd.target)]].filter(Boolean);
          targets.forEach((c) => (c.volume = cmd.volume));
          ok(cmd.op, `원본 소리 볼륨 ${Math.round(cmd.volume * 100)}% (${targets.length}개 클립)`);
          break;
        }
        case "set_auto_sfx": {
          p.output.autoSfx = cmd.enabled;
          ok(cmd.op, `Auto-SFX ${cmd.enabled ? "켬" : "끔"}`);
          break;
        }
      }
    } catch (e) {
      fail(cmd.op, (e as Error).message);
    }
  }
  clampTimeline(p);
  if (commands.some((c) => c.op === "add_sfx")) {
    const before = p.timeline.sfx.length;
    p.timeline.sfx = thinSfx(p.timeline.sfx);
    const dropped = before - p.timeline.sfx.length;
    if (dropped) res.applied.push({ op: "add_sfx", summary: `너무 촘촘한 효과음 ${dropped}개 정리 (4초 이내 겹침, 같은 소리 15초 이내 반복)` });
  }
  if (p.output.autoSfx) applyAutoSfx(p.timeline);
  else p.timeline.sfx = p.timeline.sfx.filter((s) => !s.auto);
  return res;
}

/** Keep captions/audio inside the edited video's length. */
export function clampTimeline(p: Project) {
  const tl = p.timeline;
  const total = timelineDuration({ ...tl, captions: [], music: [], sfx: [] });
  if (!total) return;
  tl.captions = tl.captions.filter((c) => c.start < total - 0.1).map((c) => ({ ...c, end: Math.min(c.end, total) }));
  tl.music = tl.music.filter((c) => c.start < total - 0.1).map((c) => ({ ...c, end: Math.min(c.end, total) }));
  tl.sfx = tl.sfx.filter((c) => c.start < total);
  // captions sharing a position must not overlap (source-mapped captions can
  // collide after cuts); shorten the earlier one so the next reads cleanly
  const caps = [...tl.captions].sort((a, b) => a.start - b.start);
  for (let i = 0; i < caps.length; i++) {
    for (let k = i + 1; k < caps.length && caps[k].start < caps[i].end; k++) {
      const a = caps[i], b = caps[k];
      if (Math.abs(a.box.y - b.box.y) < 0.08 && b.start - a.start >= 0.3) a.end = Math.round(b.start * 1000) / 1000;
    }
  }
}

/** Auto-SFX: pair caption motions with sound effects (Pop-in → 뿅, Shake → 쿵 ...). */
export function applyAutoSfx(tl: Timeline) {
  const manual = tl.sfx.filter((s) => !s.auto);
  const auto: AudioClip[] = [];
  // Sparse by design: one sound per caption at most, nothing within 6 s of
  // another effect, and the same sound never twice within 12 s. Repeating a
  // pop on every caption reads as a noisy loop, not as emphasis.
  const all = () => [...manual, ...auto];
  const tooClose = (t: number, id: string) => all().some((s) => Math.abs(s.start - t) < 6 || (s.source.type === "synth" && s.source.sfxId === id && Math.abs(s.start - t) < 12));
  for (const c of [...tl.captions].sort((a, b) => a.start - b.start)) {
    const picks: { at: number; anim: string }[] = [];
    if (c.animation.emphasis !== "none") picks.push({ at: c.start + Math.min(c.animation.duration, (c.end - c.start) / 2), anim: c.animation.emphasis });
    if (c.animation.char !== "none") picks.push({ at: c.start, anim: c.animation.char });
    if (c.animation.in !== "none") picks.push({ at: c.start, anim: c.animation.in });
    for (const pk of picks) {
      const sfxId = ANIM_BY_ID.get(pk.anim)?.sfx;
      const s = sfxId && SFX_BY_ID.get(sfxId);
      if (!s || tooClose(pk.at, s.id)) continue;
      const chars = Array.from(docToPlainText(c.doc)).length;
      const dur = s.id === "typing" ? Math.max(0.3, Math.min(1.5, c.end - pk.at, chars * (ANIM_BY_ID.get(pk.anim)?.charStep ?? 0.06) + 0.15)) : s.duration;
      auto.push({ id: uid("s"), source: { type: "synth", sfxId: s.id }, start: pk.at, end: pk.at + dur, offset: 0, volume: 0.45, fadeIn: 0, fadeOut: 0, auto: true, label: s.name });
      break; // one per caption
    }
  }
  tl.sfx = [...manual, ...auto].sort((a, b) => a.start - b.start);
}

export function describeTimeline(p: Project): string {
  const tl = p.timeline;
  const lines: string[] = [];
  lines.push(`출력: ${p.output.aspect} ${p.output.width}x${p.output.height} ${p.output.fps}fps, 총 ${timelineDuration(tl).toFixed(1)}초, Auto-SFX ${p.output.autoSfx ? "on" : "off"}`);
  layoutVideo(tl.video).forEach((pl, i) => lines.push(`클립[${i}] id=${pl.clip.id} media=${pl.clip.mediaId} 원본 ${pl.clip.in.toFixed(2)}-${pl.clip.out.toFixed(2)} → 타임라인 ${pl.start.toFixed(2)}-${pl.end.toFixed(2)} 줌${pl.clip.zoom} 색감=${pl.clip.color.preset} 전환=${pl.clip.transition?.type ?? "cut"}${pl.clip.label ? ` (${pl.clip.label})` : ""}`));
  tl.captions.forEach((c, i) => lines.push(`자막[${i}] id=${c.id} ${c.start.toFixed(2)}-${c.end.toFixed(2)} "${(c.doc.content ?? []).map((n) => (n.content ?? []).map((x) => x.text ?? "").join("")).join(" / ")}" preset=${c.presetId} in=${c.animation.in} emph=${c.animation.emphasis} char=${c.animation.char}`));
  tl.music.forEach((a) => lines.push(`음악 id=${a.id} ${a.label} ${a.start.toFixed(1)}-${a.end.toFixed(1)} vol=${a.volume}`));
  tl.sfx.forEach((a) => lines.push(`효과음 id=${a.id} ${a.label} @${a.start.toFixed(1)}${a.auto ? " (auto)" : ""}`));
  return lines.join("\n");
}

export { clipDuration };


/** Media ids that are copies of an earlier asset in the project (same content
 *  hash, or same byte size + kind + duration + resolution for older uploads). */
export function duplicateMediaIds(p: Project): Set<string> {
  const seen = new Map<string, string>();
  const dup = new Set<string>();
  for (const m of p.media) {
    if (m.status === "failed") continue;
    const keys = [m.contentHash ? `h:${m.contentHash}` : "", `s:${m.kind}|${m.size}|${m.meta?.duration?.toFixed(2) ?? "?"}|${m.meta?.width ?? "?"}x${m.meta?.height ?? "?"}`].filter(Boolean);
    if (keys.some((k) => seen.has(k))) { dup.add(m.id); continue; }
    keys.forEach((k) => seen.set(k, m.id));
  }
  return dup;
}


/** Removes generated sound effects that would pile up: anything within 4 s of a
 *  kept effect, or the same sound again within 15 s. Earlier effects win. */
export function thinSfx(sfx: AudioClip[]): AudioClip[] {
  const kept: AudioClip[] = [];
  for (const s of [...sfx].sort((a, b) => a.start - b.start)) {
    const id = s.source.type === "synth" ? s.source.sfxId : s.source.type === "media" ? s.source.mediaId : "";
    const clash = kept.some((k) => {
      const kid = k.source.type === "synth" ? k.source.sfxId : k.source.type === "media" ? k.source.mediaId : "";
      return Math.abs(k.start - s.start) < 4 || (kid === id && Math.abs(k.start - s.start) < 15);
    });
    if (!clash) kept.push(s);
  }
  return kept;
}
