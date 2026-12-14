// Compiles the timeline's captions into an ASS script for libass.
// Every frame is sampled with the SAME motion functions the CSS preview uses
// (lib/animations.ts) and the SAME layout (lib/captionLayout.ts).
import type { Caption } from "../types";
import { layoutCaption, splitColor, type CaptionLayout, type StyledRun } from "../captionLayout";
import { blockState, charState, type AnimState, ANIM_BY_ID } from "../animations";
import { faceFor } from "./ttf";

function assColor(hex: string) {
  const { rgb } = splitColor(hex);
  return `&H${rgb.slice(5, 7)}${rgb.slice(3, 5)}${rgb.slice(1, 3)}&`.toUpperCase();
}
function assAlpha(a: number) {
  const v = Math.round((1 - Math.min(1, Math.max(0, a))) * 255);
  return `&H${v.toString(16).padStart(2, "0").toUpperCase()}&`;
}
function ts(sec: number) {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}
function esc(t: string) {
  return t.replace(/\\/g, "\\\\").replace(/{/g, "\\{").replace(/}/g, "\\}").replace(/\n/g, " ");
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** CSS px → libass \fs for the given face (libass sizes by win ascent+descent). */
export function assFontSize(run: StyledRun) {
  const f = faceFor(run.font, run.weight);
  const ratio = f ? (f.winAscent + f.winDescent) / f.upm : 1.2;
  return run.sizePx * ratio;
}

function runTags(run: StyledRun, layout: CaptionLayout, block: AnimState, scaleY: number, charOpacity: number, mark: number) {
  const p = layout.preset;
  const face = faceFor(run.font, run.weight);
  const fill = splitColor(run.color);
  const op = block.opacity * charOpacity;
  const tags: string[] = [];
  tags.push(`\\fn${face?.family ?? run.font}`, `\\b${face?.bold ? 1 : 0}`, `\\i${run.italic ? 1 : 0}`, `\\u${run.underline ? 1 : 0}`);
  tags.push(`\\fs${r2(assFontSize(run))}`);
  tags.push(`\\fscx${r2(block.scale * 100)}`, `\\fscy${r2(block.scale * scaleY * 100)}`);
  tags.push(`\\fsp${r2(p.letterSpacing * run.sizePx)}`);
  tags.push(`\\c${assColor(run.color)}`, `\\1a${assAlpha(fill.alpha * op)}`);
  if (p.mode === "box") {
    const bg = splitColor(p.bg ?? "#000000");
    tags.push(`\\3c${assColor(bg.rgb)}`, `\\3a${assAlpha(bg.alpha * block.opacity)}`, `\\bord${r2(p.boxPad * layout.scale)}`);
  } else if (run.highlight && mark > 0) {
    const hl = splitColor(run.highlight);
    const w = Math.max(p.outline?.width ?? 0, 7) * layout.scale * 1.6;
    tags.push(`\\3c${assColor(hl.rgb)}`, `\\3a${assAlpha(hl.alpha * op * mark)}`, `\\bord${r2(w)}`);
  } else if (p.outline && p.outline.width > 0) {
    const oc = splitColor(p.outline.color);
    tags.push(`\\3c${assColor(oc.rgb)}`, `\\3a${assAlpha(oc.alpha * op)}`, `\\bord${r2(p.outline.width * layout.scale)}`);
  } else tags.push(`\\bord0`);
  if (p.shadow && (p.shadow.x || p.shadow.y)) {
    const sc = splitColor(p.shadow.color);
    tags.push(`\\4c${assColor(sc.rgb)}`, `\\4a${assAlpha(sc.alpha * op)}`, `\\xshad${r2(p.shadow.x * layout.scale)}`, `\\yshad${r2(p.shadow.y * layout.scale)}`);
  } else tags.push(`\\shad0`);
  return tags.join("");
}

function lineText(layout: CaptionLayout, li: number, cap: Caption, t: number, block: AnimState, total: number): string {
  const line = layout.lines[li];
  const hasChar = ANIM_BY_ID.has(cap.animation.char);
  let out = "";
  let idx = line.charOffset;
  for (const run of line.runs) {
    if (!hasChar) {
      out += `{${runTags(run, layout, block, 1, 1, 1)}}${esc(run.text)}`;
      idx += Array.from(run.text).length;
      continue;
    }
    let prevTags = "";
    for (const ch of Array.from(run.text)) {
      const cs = charState(cap.animation, t, idx++, total);
      const tags = runTags(run, layout, block, cs.scaleY, cs.opacity, run.highlight ? cs.mark : 1);
      out += (tags === prevTags ? "" : `{${tags}}`) + esc(ch);
      prevTags = tags;
    }
  }
  return out;
}

function eventFor(layout: CaptionLayout, li: number, cap: Caption, t: number, total: number): string {
  const line = layout.lines[li];
  const block = blockState(cap.animation, t, total);
  const an = line.align === "left" ? 4 : line.align === "right" ? 6 : 5;
  const size = Math.max(...line.runs.map((r) => r.sizePx), 1);
  const x = line.anchorX + block.x * size;
  const y = line.centerY + block.y * size;
  const head = `{\\an${an}\\pos(${r2(x)},${r2(y)})\\org(${r2(x)},${r2(y)})\\frz${r2(-block.rotate)}\\blur${r2(block.blur * size)}}`;
  return head + lineText(layout, li, cap, t, block, total);
}

export function buildAss(captions: Caption[], width: number, height: number, fps: number): string {
  const head = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Line,IBM Plex Sans KR,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1",
    "Style: Box,IBM Plex Sans KR,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,3,0,0,5,0,0,0,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events: string[] = [];
  const step = 1 / fps;
  const sorted = [...captions].sort((a, b) => a.start - b.start);
  sorted.forEach((cap, ci) => {
    const total = cap.end - cap.start;
    if (total <= 0.02) return;
    const layout = layoutCaption(cap, width, height);
    const style = layout.preset.mode === "box" ? "Box" : "Line";
    layout.lines.forEach((_, li) => {
      // sample every frame, merge identical consecutive frames into one event
      let curText = "";
      let curStart = 0;
      const frames = Math.max(1, Math.round(total / step));
      for (let f = 0; f <= frames; f++) {
        const t = Math.min(total, f * step);
        const text = f < frames ? eventFor(layout, li, cap, t + step / 2, total) : "";
        if (text !== curText) {
          if (curText) events.push(`Dialogue: ${ci % 50},${ts(cap.start + curStart)},${ts(cap.start + t)},${style},,0,0,0,,${curText}`);
          curText = text;
          curStart = t;
        }
      }
    });
  });
  return [...head, ...events].join("\n") + "\n";
}
