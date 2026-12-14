// Font registry shared by the browser preview (@font-face) and the FFmpeg/libass
// renderer (fontsdir). Using the exact same files on both sides is what keeps
// caption typography identical between preview and export.

export interface FontFace {
  weight: number;
  file: string;
}
export interface FontFamilyDef {
  family: string;
  label: string;
  faces: FontFace[];
  mood: string;
}

export const FONTS: FontFamilyDef[] = [
  { family: "IBM Plex Sans KR", label: "IBM Plex Sans KR", mood: "neutral", faces: [
    { weight: 400, file: "IBMPlexSansKR-Regular.ttf" },
    { weight: 500, file: "IBMPlexSansKR-Medium.ttf" },
    { weight: 600, file: "IBMPlexSansKR-SemiBold.ttf" },
    { weight: 700, file: "IBMPlexSansKR-Bold.ttf" },
  ] },
  { family: "Gothic A1", label: "고딕 A1", mood: "clean", faces: [
    { weight: 400, file: "GothicA1-Regular.ttf" },
    { weight: 700, file: "GothicA1-Bold.ttf" },
    { weight: 900, file: "GothicA1-Black.ttf" },
  ] },
  { family: "Black Han Sans", label: "검은고딕", mood: "impact", faces: [{ weight: 400, file: "BlackHanSans-Regular.ttf" }] },
  { family: "Do Hyeon", label: "도현", mood: "variety", faces: [{ weight: 400, file: "DoHyeon-Regular.ttf" }] },
  { family: "Jua", label: "주아", mood: "cute", faces: [{ weight: 400, file: "Jua-Regular.ttf" }] },
  { family: "Gugi", label: "구기", mood: "retro", faces: [{ weight: 400, file: "Gugi-Regular.ttf" }] },
  { family: "Dongle", label: "동글", mood: "round", faces: [{ weight: 700, file: "Dongle-Bold.ttf" }] },
  { family: "Sunflower", label: "해바라기", mood: "friendly", faces: [
    { weight: 500, file: "Sunflower-Medium.ttf" },
    { weight: 700, file: "Sunflower-Bold.ttf" },
  ] },
  { family: "Gowun Dodum", label: "고운돋움", mood: "soft", faces: [{ weight: 400, file: "GowunDodum-Regular.ttf" }] },
  { family: "Nanum Myeongjo", label: "나눔명조", mood: "cinematic", faces: [
    { weight: 400, file: "NanumMyeongjo-Regular.ttf" },
    { weight: 800, file: "NanumMyeongjo-ExtraBold.ttf" },
  ] },
  { family: "Song Myung", label: "송명", mood: "classic", faces: [{ weight: 400, file: "SongMyung-Regular.ttf" }] },
  { family: "Yeon Sung", label: "연성", mood: "handwritten", faces: [{ weight: 400, file: "YeonSung-Regular.ttf" }] },
  { family: "Nanum Pen Script", label: "나눔펜", mood: "handwritten", faces: [{ weight: 400, file: "NanumPenScript-Regular.ttf" }] },
  { family: "East Sea Dokdo", label: "동해독도", mood: "brush", faces: [{ weight: 400, file: "EastSeaDokdo-Regular.ttf" }] },
];

export const FONT_FAMILIES = FONTS.map((f) => f.family);

export function fontFaceCss(base = "/fonts"): string {
  return FONTS.flatMap((f) =>
    f.faces.map(
      (face) =>
        `@font-face{font-family:"${f.family}";src:url("${base}/${face.file}") format("truetype");font-weight:${face.weight};font-style:normal;font-display:swap;}`,
    ),
  ).join("\n");
}

/** Closest real weight a family ships with — the renderer can only use real faces. */
export function nearestWeight(family: string, weight: number): number {
  const def = FONTS.find((f) => f.family === family);
  if (!def) return weight;
  return def.faces.reduce((best, f) => (Math.abs(f.weight - weight) < Math.abs(best - weight) ? f.weight : best), def.faces[0].weight);
}
