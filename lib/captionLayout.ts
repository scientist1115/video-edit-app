// Shared caption layout: turns a Tiptap JSON document + preset + caption
// overrides into positioned lines of styled runs. The browser preview and the
// ASS renderer both consume this exact structure.
import type { Caption, RichDoc, RichNode } from "./types";
import { getPreset, type CaptionPreset } from "./presets";
import { nearestWeight } from "./fonts";

export interface StyledRun {
  text: string;
  font: string;
  weight: number;
  italic: boolean;
  sizePx: number;
  color: string; // #RRGGBB or #RRGGBBAA
  highlight: string | null; // highlighter colour
  underline: boolean;
}

export interface LayoutLine {
  align: "left" | "center" | "right";
  runs: StyledRun[];
  anchorX: number; // output px
  centerY: number; // output px
  heightPx: number;
  charOffset: number; // index of first char across caption
}

export interface CaptionLayout {
  preset: CaptionPreset;
  lines: LayoutLine[];
  scale: number; // output px per preset px
  totalChars: number;
}

interface RawRun { text: string; marks: RichNode["marks"] }
interface RawLine { align?: string; runs: RawRun[] }

export function docToRawLines(doc: RichDoc | undefined): RawLine[] {
  const lines: RawLine[] = [];
  for (const block of doc?.content ?? []) {
    const align = (block.attrs?.textAlign as string) || undefined;
    let cur: RawLine = { align, runs: [] };
    const walk = (n: RichNode) => {
      if (n.type === "text" && n.text) cur.runs.push({ text: n.text, marks: n.marks });
      else if (n.type === "hardBreak") { lines.push(cur); cur = { align, runs: [] }; }
      else n.content?.forEach(walk);
    };
    block.content?.forEach(walk);
    lines.push(cur);
  }
  // drop trailing empty lines
  while (lines.length && !lines[lines.length - 1].runs.some((r) => r.text.trim())) lines.pop();
  return lines;
}

export function docToPlainText(doc: RichDoc | undefined): string {
  return docToRawLines(doc).map((l) => l.runs.map((r) => r.text).join("")).join("\n");
}

export function textToDoc(text: string, emphasis: string[] = [], emphasisColor?: string): RichDoc {
  const paragraphs = text.split(/\n+/).filter((p) => p.trim().length);
  return {
    type: "doc",
    content: (paragraphs.length ? paragraphs : [""]).map((p) => ({
      type: "paragraph",
      content: splitEmphasis(p, emphasis).map((seg) =>
        seg.em
          ? { type: "text", text: seg.text, marks: [{ type: "highlight", attrs: { color: emphasisColor ?? null } }, { type: "bold" }] }
          : { type: "text", text: seg.text },
      ).filter((n) => n.text),
    })),
  };
}

function splitEmphasis(text: string, words: string[]) {
  const ws = words.map((w) => w.trim()).filter(Boolean);
  if (!ws.length) return [{ text, em: false }];
  const re = new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(re).map((t) => ({ text: t, em: ws.includes(t) }));
}

function parseSize(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^([\d.]+)(em|x)?$/);
  if (m) return parseFloat(m[1]);
  return null;
}

export function layoutCaption(cap: Caption, outW: number, outH: number): CaptionLayout {
  const preset = getPreset(cap.presetId);
  const scale = Math.min(outW, outH) / 1080;
  const baseSize = preset.size * cap.sizeScale * scale;
  const raw = docToRawLines(cap.doc);
  let charOffset = 0;
  const maxW = Math.max(40, cap.box.width * outW * (preset.mode === "box" ? 0.86 : 0.92));
  const styled = raw.map((rl) => ({ align: rl.align, runs: rl.runs.map((r) => {
      let font = preset.font, weight = preset.weight, italic = false, color = preset.color, highlight: string | null = null, underline = false, size = baseSize;
      for (const m of r.marks ?? []) {
        if (m.type === "bold") weight = Math.max(700, preset.weight >= 700 ? 900 : 700);
        if (m.type === "italic") italic = true;
        if (m.type === "underline") underline = true;
        if (m.type === "highlight") highlight = (m.attrs?.color as string) || preset.highlight;
        if (m.type === "textStyle") {
          if (m.attrs?.color) color = String(m.attrs.color);
          if (m.attrs?.fontFamily) font = String(m.attrs.fontFamily).replace(/["']/g, "").split(",")[0].trim();
          const fs = parseSize(m.attrs?.fontSize);
          if (fs) size = baseSize * fs;
        }
      }
      weight = nearestWeight(font, weight);
      if (highlight && preset.mode !== "box" && contrast(color, highlight) < 2.4) color = contrast("#111111", highlight) > contrast("#FFFFFF", highlight) ? "#111111" : "#FFFFFF";
      return { text: r.text, font, weight, italic, sizePx: size, color: normColor(color), highlight: highlight ? normColor(highlight) : null, underline } as StyledRun;
    }) }));
  // Explicit lines are kept; a line wider than the caption box wraps at the
  // last space that fits (or between characters for long unbroken text).
  // Both the CSS preview and the ASS export use these lines verbatim.
  const wrapped = styled.flatMap((l) => wrapRuns(l.runs, maxW, preset.letterSpacing).map((runs) => ({ align: l.align, runs })));
  const lines: LayoutLine[] = wrapped.map((rl) => {
    const runs = rl.runs;
    const maxSize = runs.reduce((m, r) => Math.max(m, r.sizePx), baseSize);
    const align = (rl.align as LayoutLine["align"]) || preset.align;
    const line: LayoutLine = { align, runs, anchorX: 0, centerY: 0, heightPx: maxSize * preset.lineHeight, charOffset };
    charOffset += runs.reduce((n, r) => n + Array.from(r.text).length, 0);
    return line;
  });
  const total = lines.reduce((s, l) => s + l.heightPx, 0);
  let y = cap.box.y * outH - total / 2;
  const half = (cap.box.width * outW) / 2;
  for (const l of lines) {
    l.centerY = y + l.heightPx / 2;
    y += l.heightPx;
    l.anchorX = l.align === "left" ? cap.box.x * outW - half : l.align === "right" ? cap.box.x * outW + half : cap.box.x * outW;
  }
  return { preset, lines, scale, totalChars: charOffset };
}

export function normColor(c: string): string {
  c = c.trim();
  if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + c.slice(1).split("").map((x) => x + x).join("").toUpperCase();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)) return c.toUpperCase();
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b, a] = m[1].split(",").map((x) => parseFloat(x));
    const h = (n: number) => Math.round(n).toString(16).padStart(2, "0");
    return `#${h(r)}${h(g)}${h(b)}${a !== undefined && a < 1 ? h(a * 255) : ""}`.toUpperCase();
  }
  return "#FFFFFF";
}

/** Split hex into rgb + alpha (0..1). */
export function splitColor(c: string): { rgb: string; alpha: number } {
  const n = normColor(c);
  return { rgb: n.slice(0, 7), alpha: n.length === 9 ? parseInt(n.slice(7, 9), 16) / 255 : 1 };
}

export function defaultCaption(id: string, start: number, end: number, text: string, presetId?: string): Caption {
  const p = getPreset(presetId);
  return {
    id,
    start,
    end,
    doc: textToDoc(text),
    presetId: p.id,
    animation: { ...p.defaultAnimation },
    box: { x: 0.5, y: p.posY, width: 0.86 },
    sizeScale: 1,
  };
}

function luminance(hex: string) {
  const { rgb } = splitColor(hex);
  const c = [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}


/** Approximate advance width of one character, in em. Deliberately generous so
 *  estimated lines never end up wider than the rendered ones. */
function charEm(ch: string): number {
  const c = ch.codePointAt(0) ?? 0;
  if (ch === " ") return 0.3;
  if ((c >= 0xac00 && c <= 0xd7a3) || (c >= 0x3130 && c <= 0x318f) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0xff00 && c <= 0xffef)) return 1.0;
  if (/[A-Z0-9@#%&MW]/.test(ch)) return 0.68;
  if (/[a-z]/.test(ch)) return 0.56;
  return 0.4;
}

export function estimateRunsWidth(runs: StyledRun[], letterSpacing = 0): number {
  let w = 0;
  for (const r of runs) for (const ch of Array.from(r.text)) w += (charEm(ch) + letterSpacing) * r.sizePx;
  return w;
}

function wrapRuns(runs: StyledRun[], maxW: number, letterSpacing: number): StyledRun[][] {
  // flatten to characters that remember their run
  const chars: { ch: string; run: StyledRun; w: number }[] = [];
  for (const r of runs) for (const ch of Array.from(r.text)) chars.push({ ch, run: r, w: (charEm(ch) + letterSpacing) * r.sizePx });
  const total = chars.reduce((s, c) => s + c.w, 0);
  if (total <= maxW || chars.length < 2) return [runs];
  const out: { ch: string; run: StyledRun }[][] = [];
  let start = 0;
  while (start < chars.length) {
    let w = 0, end = start, lastSpace = -1;
    while (end < chars.length && (w + chars[end].w <= maxW || end === start)) {
      if (chars[end].ch === " ") lastSpace = end;
      w += chars[end].w;
      end++;
    }
    if (end < chars.length && lastSpace > start) end = lastSpace; // break at the space
    out.push(chars.slice(start, end));
    start = end;
    while (start < chars.length && chars[start].ch === " ") start++;
  }
  // regroup characters into runs
  return out.map((line) => {
    const rs: StyledRun[] = [];
    let src: StyledRun | null = null;
    for (const c of line) {
      if (src === c.run && rs.length) rs[rs.length - 1].text += c.ch;
      else { rs.push({ ...c.run, text: c.ch }); src = c.run; }
    }
    // trim trailing spaces
    if (rs.length) rs[rs.length - 1].text = rs[rs.length - 1].text.replace(/\s+$/, "");
    return rs.filter((r) => r.text.length);
  }).filter((l) => l.length);
}
