import fs from "node:fs";
import path from "node:path";
import { FONTS } from "../fonts";

// Minimal TrueType reader: we need the real family/subfamily names (what
// libass matches on) and vertical metrics (to convert CSS px <-> ASS \fs).
export interface FaceInfo {
  file: string;
  family: string; // nameID 1 — what \fn must reference
  subfamily: string; // nameID 2
  bold: boolean;
  upm: number;
  winAscent: number;
  winDescent: number;
  hheaAscent: number;
  hheaDescent: number;
}

function readFace(file: string): FaceInfo {
  const buf = fs.readFileSync(file);
  const numTables = buf.readUInt16BE(4);
  const tables: Record<string, number> = {};
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    tables[buf.toString("ascii", rec, rec + 4)] = buf.readUInt32BE(rec + 8);
  }
  const head = tables["head"], os2 = tables["OS/2"], hhea = tables["hhea"], name = tables["name"];
  const upm = buf.readUInt16BE(head + 18);
  const winAscent = buf.readUInt16BE(os2 + 74);
  const winDescent = buf.readUInt16BE(os2 + 76);
  const hheaAscent = buf.readInt16BE(hhea + 4);
  const hheaDescent = buf.readInt16BE(hhea + 6);
  const count = buf.readUInt16BE(name + 2);
  const strOff = name + buf.readUInt16BE(name + 4);
  const names: Record<number, string> = {};
  for (let i = 0; i < count; i++) {
    const r = name + 6 + i * 12;
    const platform = buf.readUInt16BE(r), encoding = buf.readUInt16BE(r + 2), lang = buf.readUInt16BE(r + 4);
    const id = buf.readUInt16BE(r + 6), len = buf.readUInt16BE(r + 8), off = buf.readUInt16BE(r + 10);
    if (platform === 3 && encoding === 1 && lang === 0x409 && !names[id]) {
      const b = buf.subarray(strOff + off, strOff + off + len);
      let s = "";
      for (let j = 0; j + 1 < b.length; j += 2) s += String.fromCharCode(b.readUInt16BE(j));
      names[id] = s;
    }
  }
  const sub = names[2] ?? "Regular";
  return { file, family: names[1] ?? path.basename(file), subfamily: sub, bold: /bold/i.test(sub), upm, winAscent, winDescent, hheaAscent, hheaDescent: Math.abs(hheaDescent) };
}

let cache: Map<string, FaceInfo> | null = null;

export function fontsDir() {
  return path.join(process.cwd(), "public", "fonts");
}

/** key: `${family}|${weight}` from the shared font registry */
export function faceTable(): Map<string, FaceInfo> {
  if (cache) return cache;
  cache = new Map();
  for (const f of FONTS) for (const face of f.faces) {
    try { cache.set(`${f.family}|${face.weight}`, readFace(path.join(fontsDir(), face.file))); } catch { /* missing font file */ }
  }
  return cache;
}

export function faceFor(family: string, weight: number): FaceInfo | undefined {
  const t = faceTable();
  return t.get(`${family}|${weight}`) ?? [...t.entries()].find(([k]) => k.startsWith(family + "|"))?.[1];
}
