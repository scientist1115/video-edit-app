// 200 caption style presets (100 variety / 100 general), generated from
// hand-tuned category recipes. `verifyPresets()` checks that every preset is
// visually distinct (no two share the same rendered signature).
import type { CaptionAnimation } from "./types";

export type PresetMode = "outline" | "box" | "plain";

export interface CaptionPreset {
  id: string;
  name: string;
  group: "variety" | "general";
  category: string;
  categoryLabel: string;
  font: string;
  size: number; // px at 1080 short side
  weight: number;
  color: string;
  mode: PresetMode;
  bg: string | null; // box color (box mode)
  boxPad: number; // px, box padding (box mode)
  highlight: string; // color used for highlighted words
  outline: { width: number; color: string } | null;
  shadow: { x: number; y: number; color: string } | null;
  letterSpacing: number; // em
  lineHeight: number; // multiple of font size
  align: "left" | "center" | "right";
  posY: number; // default vertical position 0..1
  animations: string[]; // applicable animation ids
  defaultAnimation: CaptionAnimation;
}

export const CATEGORIES: { key: string; label: string; group: "variety" | "general" }[] = [
  { key: "emotion", label: "감정 강조형", group: "variety" },
  { key: "bubble", label: "말풍선형", group: "variety" },
  { key: "box", label: "배경 박스형", group: "variety" },
  { key: "reaction", label: "유머·리액션형", group: "variety" },
  { key: "title", label: "강조 타이틀형", group: "variety" },
  { key: "situation", label: "상황 설명형", group: "variety" },
  { key: "broadcast", label: "방송 자막형", group: "variety" },
  { key: "colorpop", label: "컬러 강조형", group: "variety" },
  { key: "stroke", label: "외곽선 강조형", group: "variety" },
  { key: "depth", label: "그림자·입체형", group: "variety" },
  { key: "vlog", label: "브이로그형", group: "general" },
  { key: "cinematic", label: "시네마틱형", group: "general" },
  { key: "news", label: "뉴스·정보형", group: "general" },
  { key: "minimal", label: "미니멀 에디토리얼형", group: "general" },
  { key: "interview", label: "인터뷰형", group: "general" },
  { key: "docu", label: "다큐멘터리형", group: "general" },
  { key: "typo", label: "모던 타이포그래피형", group: "general" },
  { key: "mood", label: "감성 자막형", group: "general" },
  { key: "travel", label: "여행 영상형", group: "general" },
  { key: "edu", label: "교육·강의형", group: "general" },
];

const anim = (inA: string, outA: string, emphasis = "none", char = "none", duration = 0.4, loop = false): CaptionAnimation => ({ in: inA, out: outA, emphasis, char, duration, loop });

type Recipe = Partial<CaptionPreset> & { name: string };

function make(cat: (typeof CATEGORIES)[number], i: number, base: Partial<CaptionPreset>, r: Recipe): CaptionPreset {
  const p: CaptionPreset = {
    id: `${cat.group === "variety" ? "v" : "g"}-${cat.key}-${String(i + 1).padStart(2, "0")}`,
    group: cat.group,
    category: cat.key,
    categoryLabel: cat.label,
    font: "IBM Plex Sans KR",
    size: 64,
    weight: 700,
    color: "#FFFFFF",
    mode: "outline",
    bg: null,
    boxPad: 0,
    highlight: "#FFE14D",
    outline: { width: 5, color: "#111111" },
    shadow: null,
    letterSpacing: 0,
    lineHeight: 1.25,
    align: "center",
    posY: 0.78,
    animations: [],
    defaultAnimation: anim("fade-in", "fade-out"),
    ...base,
    ...r,
  };
  if (p.mode === "box" && !p.bg) p.bg = "#111111";
  if (p.mode === "box") p.outline = null;
  if (p.mode !== "box") { p.bg = null; p.boxPad = 0; }
  if (p.mode === "plain") p.outline = null;
  p.animations = Array.from(new Set([p.defaultAnimation.in, p.defaultAnimation.out, p.defaultAnimation.emphasis, p.defaultAnimation.char, ...(p.animations ?? [])].filter((a) => a && a !== "none")));
  return p;
}

const box = (bg: string, pad = 14): Partial<CaptionPreset> => ({ mode: "box", bg, boxPad: pad, outline: null });
const ol = (width: number, color: string): Partial<CaptionPreset> => ({ mode: "outline", outline: { width, color } });
const sh = (x: number, y: number, color: string) => ({ shadow: { x, y, color } });

const RECIPES: Record<string, { base: Partial<CaptionPreset>; list: Recipe[] }> = {
  emotion: {
    base: { font: "Black Han Sans", size: 88, weight: 400, posY: 0.62, animations: ["shake", "pop-in", "pulse"], defaultAnimation: anim("pop-in", "fade-out", "shake", "none", 0.45) },
    list: [
      { name: "분노 레드", color: "#FF3B30", ...ol(7, "#FFFFFF"), ...sh(0, 6, "#5A0000") },
      { name: "충격 화이트", color: "#FFFFFF", ...ol(8, "#000000"), size: 96 },
      { name: "설렘 핑크", color: "#FF7EB6", ...ol(6, "#FFFFFF"), font: "Jua", defaultAnimation: anim("pop-in", "fade-out", "pulse", "none", 0.5, true) },
      { name: "슬픔 블루", color: "#7FB2FF", ...ol(5, "#0B1F44"), font: "Gowun Dodum", weight: 400, size: 72, defaultAnimation: anim("blur-in", "fade-out", "float", "none", 0.8, true) },
      { name: "환희 옐로", color: "#FFD60A", ...ol(7, "#3A2A00"), defaultAnimation: anim("elastic-in", "zoom-out", "pulse", "none", 0.6) },
      { name: "당황 퍼플", color: "#C77DFF", ...ol(6, "#1E0033"), font: "Do Hyeon", defaultAnimation: anim("pop-in", "fade-out", "wobble", "none", 0.5, true) },
      { name: "공포 그린", color: "#B6FF3B", ...ol(6, "#0A1A00"), ...sh(4, 4, "#000000"), font: "East Sea Dokdo", size: 104, defaultAnimation: anim("blur-in", "blur-out", "shake", "none", 0.7) },
      { name: "감동 골드", color: "#FFC857", ...ol(4, "#4A2E00"), font: "Nanum Myeongjo", weight: 800, size: 76, defaultAnimation: anim("fade-in", "fade-out", "none", "stagger", 0.8) },
      { name: "짜증 오렌지", color: "#FF8A00", ...ol(8, "#2B1300"), size: 92, defaultAnimation: anim("zoom-in", "fade-out", "shake", "none", 0.35) },
      { name: "멘붕 그레이", color: "#DADADA", ...ol(6, "#1A1A1A"), font: "Dongle", weight: 700, size: 120, defaultAnimation: anim("slide-down-in", "slide-down-out", "elastic", "none", 0.6) },
    ],
  },
  bubble: {
    base: { font: "Jua", size: 58, weight: 400, color: "#111111", posY: 0.3, animations: ["pop-in", "elastic-in"], defaultAnimation: anim("pop-in", "pop-out", "none", "none", 0.4) },
    list: [
      { name: "기본 흰 말풍선", ...box("#FFFFFF", 18), ...sh(6, 6, "#111111") },
      { name: "노란 포스트잇", ...box("#FFE66D", 18), ...sh(5, 5, "#8A6D00") },
      { name: "민트 대화", ...box("#9BF6E3", 16), ...sh(0, 6, "#1A6B5B") },
      { name: "핑크 속마음", ...box("#FFC2E0", 16), font: "Nanum Pen Script", size: 72, ...sh(4, 4, "#B0407A") },
      { name: "검정 반전", ...box("#111111", 16), color: "#FFFFFF", ...sh(6, 6, "#FF8A5B") },
      { name: "하늘 생각풍선", ...box("#CFE8FF", 20), color: "#0D3A66", font: "Gowun Dodum", ...sh(0, 0, "#00000000") },
      { name: "레몬 외침", ...box("#F4FF52", 14), font: "Black Han Sans", size: 64, ...sh(7, 7, "#111111") },
      { name: "라벤더 속삭임", ...box("#E5D4FF", 16), color: "#3D1A78", font: "Sunflower", weight: 500, size: 54 },
      { name: "코랄 수다", ...box("#FF9F80", 16), color: "#FFFFFF", font: "Do Hyeon", ...sh(5, 5, "#7A2E14") },
      { name: "그린 채팅", ...box("#7CE38B", 14), color: "#0B3313", font: "Dongle", weight: 700, size: 84, ...sh(0, 5, "#2E7D3A") },
    ],
  },
  box: {
    base: { font: "IBM Plex Sans KR", size: 56, weight: 700, posY: 0.8, defaultAnimation: anim("slide-up-in", "fade-out", "none", "none", 0.35) },
    list: [
      { name: "블랙 박스", ...box("#111111E6", 14) },
      { name: "화이트 박스", ...box("#FFFFFFF0", 14), color: "#111111" },
      { name: "오렌지 박스", ...box("#FF8A5B", 14), color: "#111111", weight: 600 },
      { name: "반투명 그레이", ...box("#00000080", 12), weight: 500, size: 52 },
      { name: "네이비 박스", ...box("#14213D", 16), color: "#FCA311", font: "Gothic A1", weight: 900 },
      { name: "레드 박스", ...box("#E63946", 14), font: "Black Han Sans", weight: 400, size: 60 },
      { name: "옐로 박스", ...box("#FFD60A", 14), color: "#000000", font: "Do Hyeon", weight: 400, size: 62 },
      { name: "블루 박스", ...box("#2563EB", 14), font: "Gothic A1", weight: 700 },
      { name: "그린 박스", ...box("#00A86B", 14), font: "Sunflower", weight: 700, size: 58 },
      { name: "퍼플 박스", ...box("#6D28D9", 14), color: "#F5F3FF", font: "Jua", weight: 400, size: 60 },
    ],
  },
  reaction: {
    base: { font: "Do Hyeon", size: 84, weight: 400, posY: 0.45, animations: ["pop-in", "shake", "elastic"], defaultAnimation: anim("pop-in", "pop-out", "elastic", "none", 0.45) },
    list: [
      { name: "ㅋㅋㅋ 옐로", color: "#FFE600", ...ol(7, "#111111"), size: 96 },
      { name: "헐 화이트", color: "#FFFFFF", ...ol(8, "#FF3B30"), font: "Black Han Sans", size: 110 },
      { name: "대박 레인보", color: "#00E5FF", ...ol(7, "#1A0066"), ...sh(5, 5, "#FF00A8") },
      { name: "띠용 퍼플", color: "#D0A2FF", ...ol(6, "#2B0057"), font: "Dongle", weight: 700, size: 130, defaultAnimation: anim("elastic-in", "zoom-out", "wobble", "none", 0.6, true) },
      { name: "엥? 하늘", color: "#9AD8FF", ...ol(6, "#06314F"), font: "Jua", defaultAnimation: anim("pop-in", "fade-out", "wobble", "none", 0.5) },
      { name: "킹받네 레드", color: "#FF5A5F", ...ol(8, "#FFFFFF"), ...sh(0, 7, "#111111"), defaultAnimation: anim("zoom-in", "fade-out", "shake", "none", 0.3, true) },
      { name: "흐뭇 핑크", color: "#FFB3D1", ...ol(5, "#6B1E44"), font: "Nanum Pen Script", size: 104, defaultAnimation: anim("fade-in", "fade-out", "float", "none", 0.8, true) },
      { name: "현타 그레이", color: "#BFBFBF", ...ol(5, "#2A2A2A"), font: "Gowun Dodum", size: 70, defaultAnimation: anim("slide-down-in", "fade-out", "none", "typewriter", 0.6) },
      { name: "꿀잼 오렌지", color: "#FF9F1C", ...ol(7, "#2E1500"), font: "Gugi", size: 80 },
      { name: "소름 그린", color: "#7CFF6B", ...ol(6, "#002B0C"), ...sh(4, 4, "#000000"), font: "Yeon Sung", size: 92, defaultAnimation: anim("blur-in", "blur-out", "shake", "none", 0.5) },
    ],
  },
  title: {
    base: { font: "Black Han Sans", size: 104, weight: 400, posY: 0.2, animations: ["zoom-in", "slide-down-in"], defaultAnimation: anim("zoom-in", "fade-out", "none", "none", 0.5) },
    list: [
      { name: "임팩트 화이트", color: "#FFFFFF", ...ol(9, "#111111") },
      { name: "오프닝 옐로", color: "#FFE14D", ...ol(8, "#111111"), ...sh(0, 10, "#111111") },
      { name: "레트로 구기", font: "Gugi", color: "#FF6B6B", ...ol(7, "#2D1B69"), size: 96 },
      { name: "에피소드 박스", ...box("#111111", 22), color: "#FF8A5B", size: 88 },
      { name: "명조 타이틀", font: "Nanum Myeongjo", weight: 800, color: "#FFFFFF", mode: "plain", ...sh(0, 4, "#000000AA"), size: 92, letterSpacing: 0.06, defaultAnimation: anim("blur-in", "blur-out", "none", "none", 1.0) },
      { name: "블록 레드", ...box("#E10600", 20), color: "#FFFFFF", size: 96, letterSpacing: -0.02 },
      { name: "와이드 고딕", font: "Gothic A1", weight: 900, color: "#FFFFFF", ...ol(6, "#000000"), letterSpacing: 0.12, size: 84 },
      { name: "네온 시안", color: "#00F0FF", ...ol(5, "#001F3F"), ...sh(0, 0, "#00000000"), font: "Do Hyeon", size: 112, defaultAnimation: anim("blur-in", "fade-out", "pulse", "none", 0.6, true) },
      { name: "붓글씨 타이틀", font: "East Sea Dokdo", color: "#FFFFFF", ...ol(5, "#000000"), size: 150, defaultAnimation: anim("fade-in", "fade-out", "none", "stagger", 0.8) },
      { name: "옐로 블록", ...box("#FFD400", 20), color: "#111111", size: 100, defaultAnimation: anim("slide-down-in", "slide-up-out", "none", "none", 0.45) },
    ],
  },
  situation: {
    base: { font: "Sunflower", size: 46, weight: 700, posY: 0.14, align: "left", defaultAnimation: anim("slide-down-in", "fade-out", "none", "typewriter", 0.4) },
    list: [
      { name: "상황 설명 블랙", ...box("#111111CC", 12), color: "#FFFFFF" },
      { name: "괄호 설명", color: "#FFFFFF", ...ol(4, "#333333"), mode: "outline", font: "Gowun Dodum", weight: 400 },
      { name: "메모 노트", ...box("#FFF7AE", 12), color: "#3B3200", font: "Nanum Pen Script", weight: 400, size: 64 },
      { name: "회색 캡션", ...box("#3A3A3ACC", 10), color: "#E8E8E8", weight: 500, size: 42 },
      { name: "장소 태그", ...box("#FF8A5B", 10), color: "#FFFFFF", font: "IBM Plex Sans KR", weight: 600, size: 40, letterSpacing: 0.04 },
      { name: "시간 경과", color: "#FFE14D", ...ol(4, "#111111"), font: "Do Hyeon", weight: 400, size: 54, align: "center", posY: 0.5, defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.6) },
      { name: "속마음 이탤릭", color: "#D9F0FF", ...ol(3, "#0D2B45"), font: "Yeon Sung", weight: 400, size: 56 },
      { name: "정보 바", ...box("#0F172AE6", 12), color: "#7DD3FC", font: "Gothic A1", weight: 700, size: 40 },
      { name: "우측 주석", color: "#FFFFFF", ...ol(3, "#000000"), align: "right", font: "IBM Plex Sans KR", weight: 500, size: 40 },
      { name: "흰 라벨", ...box("#FFFFFF", 10), color: "#111111", font: "Jua", weight: 400, size: 46 },
    ],
  },
  broadcast: {
    base: { font: "Gothic A1", size: 58, weight: 900, posY: 0.82, defaultAnimation: anim("slide-up-in", "slide-down-out", "none", "none", 0.3) },
    list: [
      { name: "지상파 예능", color: "#FFFFFF", ...ol(6, "#1E3A8A"), ...sh(0, 5, "#0B1640") },
      { name: "케이블 핑크", color: "#FFFFFF", ...ol(6, "#E11D74"), ...sh(4, 4, "#5C0A2E") },
      { name: "관찰 예능", color: "#FFF4D6", ...ol(5, "#5B3A00"), font: "Sunflower", weight: 700 },
      { name: "버라이어티 옐로", color: "#FFE600", ...ol(7, "#000000"), ...sh(0, 6, "#00000099") },
      { name: "토크쇼 블루", ...box("#1D4ED8", 14), color: "#FFFFFF", weight: 700 },
      { name: "리얼리티 그린", color: "#FFFFFF", ...ol(6, "#047857") },
      { name: "음악방송 퍼플", color: "#F5D0FE", ...ol(6, "#581C87"), ...sh(4, 4, "#1E0533"), font: "Do Hyeon", weight: 400, size: 64 },
      { name: "스포츠 레드", ...box("#B91C1C", 12), color: "#FFFFFF", weight: 900, letterSpacing: 0.03 },
      { name: "드라마 해설", color: "#FFFFFF", mode: "plain", ...sh(2, 3, "#000000CC"), font: "IBM Plex Sans KR", weight: 600, size: 50 },
      { name: "생방송 오렌지", ...box("#F97316", 12), color: "#111111", weight: 900, size: 54 },
    ],
  },
  colorpop: {
    base: { font: "Jua", size: 72, weight: 400, posY: 0.7, animations: ["pop-in", "highlighter"], defaultAnimation: anim("pop-in", "fade-out", "none", "highlighter", 0.4) },
    list: [
      { name: "형광 옐로 하이라이트", color: "#FFFFFF", ...ol(5, "#111111"), highlight: "#FFF200" },
      { name: "형광 핑크 하이라이트", color: "#FFFFFF", ...ol(5, "#2B0A1E"), highlight: "#FF4FA3" },
      { name: "라임 포인트", color: "#111111", ...ol(5, "#FFFFFF"), highlight: "#B8FF3B" },
      { name: "시안 포인트", color: "#FFFFFF", ...ol(5, "#00334D"), highlight: "#00E1FF", font: "Do Hyeon" },
      { name: "오렌지 포인트", color: "#FFFFFF", ...ol(5, "#3D1600"), highlight: "#FF8A5B", font: "Black Han Sans", size: 76 },
      { name: "투톤 블루레드", color: "#3B82F6", ...ol(6, "#FFFFFF"), highlight: "#EF4444", font: "Gothic A1", weight: 900 },
      { name: "보라 마커", color: "#FFFFFF", ...ol(4, "#1E1033"), highlight: "#A855F7", font: "Sunflower", weight: 700 },
      { name: "레몬 박스 강조", ...box("#111111", 12), color: "#FFFFFF", highlight: "#FDE047", font: "IBM Plex Sans KR", weight: 700, size: 60 },
      { name: "민트 마커", color: "#0F3D3E", ...ol(6, "#E6FFFA"), highlight: "#5EEAD4", font: "Dongle", weight: 700, size: 100 },
      { name: "레드 펜", color: "#FFFFFF", ...ol(4, "#000000"), highlight: "#FF1F1F", font: "Nanum Pen Script", size: 92 },
    ],
  },
  stroke: {
    base: { font: "Black Han Sans", size: 80, weight: 400, posY: 0.72, defaultAnimation: anim("zoom-in", "fade-out", "none", "none", 0.35) },
    list: [
      { name: "두꺼운 블랙 테두리", color: "#FFFFFF", ...ol(12, "#000000") },
      { name: "화이트 테두리", color: "#111111", ...ol(10, "#FFFFFF") },
      { name: "옐로 테두리", color: "#111111", ...ol(10, "#FFE14D"), font: "Sunflower", weight: 700 },
      { name: "레드 테두리", color: "#FFFFFF", ...ol(9, "#E11D48"), size: 90 },
      { name: "블루 테두리", color: "#FFFFFF", ...ol(9, "#1D4ED8"), font: "Do Hyeon" },
      { name: "얇은 테두리", color: "#FFFFFF", ...ol(3, "#000000"), font: "IBM Plex Sans KR", weight: 700, size: 60 },
      { name: "핑크 네온 라인", color: "#FFE4F1", ...ol(6, "#FF2D95"), font: "Gugi", size: 72 },
      { name: "그린 테두리", color: "#F0FFF4", ...ol(9, "#15803D"), font: "Jua" },
      { name: "오렌지 테두리", color: "#FFFFFF", ...ol(10, "#FF8A5B"), font: "Gothic A1", weight: 900, size: 70 },
      { name: "퍼플 테두리", color: "#FDF4FF", ...ol(10, "#7E22CE"), font: "Dongle", weight: 700, size: 112 },
    ],
  },
  depth: {
    base: { font: "Black Han Sans", size: 84, weight: 400, posY: 0.6, defaultAnimation: anim("pop-in", "fade-out", "none", "none", 0.4) },
    list: [
      { name: "입체 레드", color: "#FFFFFF", ...ol(4, "#111111"), ...sh(8, 8, "#E11D48") },
      { name: "입체 블루", color: "#FFE14D", ...ol(4, "#0B1E5B"), ...sh(7, 9, "#1D4ED8") },
      { name: "롱 섀도", color: "#FFFFFF", ...ol(3, "#333333"), ...sh(12, 12, "#000000AA") },
      { name: "레트로 팝", color: "#FF6B6B", ...ol(5, "#FFFFFF"), ...sh(9, 9, "#2D1B69"), font: "Gugi" },
      { name: "소프트 드롭", color: "#FFFFFF", mode: "plain", ...sh(0, 8, "#00000088"), font: "IBM Plex Sans KR", weight: 700, size: 70 },
      { name: "골드 엠보", color: "#FFD27A", ...ol(4, "#5A3A00"), ...sh(6, 6, "#2A1A00"), font: "Nanum Myeongjo", weight: 800, size: 78 },
      { name: "카툰 3D", color: "#FFF34F", ...ol(6, "#111111"), ...sh(10, 10, "#111111"), font: "Jua", size: 90 },
      { name: "민트 3D", color: "#E6FFFB", ...ol(5, "#0F766E"), ...sh(8, 8, "#134E4A"), font: "Do Hyeon" },
      { name: "그림자 핑크", color: "#FFFFFF", ...ol(4, "#831843"), ...sh(7, 7, "#F472B6"), font: "Sunflower", weight: 700, size: 76 },
      { name: "흑백 하드 섀도", color: "#111111", ...ol(5, "#FFFFFF"), ...sh(8, 8, "#FFFFFF"), font: "Gothic A1", weight: 900, size: 72 },
    ],
  },
  vlog: {
    base: { font: "Gowun Dodum", size: 50, weight: 400, posY: 0.82, mode: "plain", ...sh(0, 3, "#00000080"), defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.5) },
    list: [
      { name: "데일리 화이트", color: "#FFFFFF" },
      { name: "크림 브이로그", color: "#FFF4E0", font: "Sunflower", weight: 500 },
      { name: "손글씨 일기", color: "#FFFFFF", font: "Nanum Pen Script", size: 72 },
      { name: "카페 브라운", ...box("#6B4F3ACC", 12), color: "#FFF8EE", font: "Gowun Dodum", shadow: null },
      { name: "미니 라벨", ...box("#FFFFFFE6", 10), color: "#333333", size: 40, font: "IBM Plex Sans KR", weight: 500, shadow: null },
      { name: "소프트 핑크", color: "#FFE3EC", ...ol(3, "#9D4C6B"), mode: "outline", shadow: null },
      { name: "연성 데일리", color: "#FFFFFF", font: "Yeon Sung", size: 58 },
      { name: "그린 루틴", color: "#E9FFE5", ...ol(3, "#2F5D2A"), mode: "outline", font: "Jua", size: 52, shadow: null },
      { name: "모노 타임스탬프", color: "#FFFFFF", font: "IBM Plex Sans KR", weight: 400, size: 38, letterSpacing: 0.08, align: "left", posY: 0.9 },
      { name: "동글 브이로그", color: "#FFFFFF", font: "Dongle", weight: 700, size: 84, ...sh(0, 4, "#00000066") },
    ],
  },
  cinematic: {
    base: { font: "Nanum Myeongjo", size: 44, weight: 400, posY: 0.86, mode: "plain", ...sh(0, 2, "#000000B3"), letterSpacing: 0.04, defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.9) },
    list: [
      { name: "클래식 명조", color: "#F5F5F5" },
      { name: "와이드 레터", color: "#FFFFFF", letterSpacing: 0.25, size: 36, font: "IBM Plex Sans KR", weight: 400 },
      { name: "골든 아워", color: "#FFD9A0", weight: 800, size: 46 },
      { name: "누아르 그레이", color: "#BDBDBD", font: "Song Myung", size: 48 },
      { name: "블러 리빌", color: "#FFFFFF", letterSpacing: 0.1, defaultAnimation: anim("blur-in", "blur-out", "none", "none", 1.2), size: 50 },
      { name: "틸 시네마", color: "#BFF6F0", font: "Gothic A1", weight: 400, size: 40, letterSpacing: 0.12 },
      { name: "레터박스 센터", color: "#FFFFFF", posY: 0.5, size: 56, weight: 800, letterSpacing: 0.08 },
      { name: "자막판 옐로", color: "#FFF3B0", font: "IBM Plex Sans KR", weight: 500, size: 42, letterSpacing: 0 },
      { name: "에필로그", color: "#E6E1D6", font: "Song Myung", size: 54, letterSpacing: 0.12, posY: 0.5, defaultAnimation: anim("fade-in", "fade-out", "none", "typewriter", 1.0) },
      { name: "얇은 화이트", color: "#FFFFFF", font: "IBM Plex Sans KR", weight: 400, size: 40, letterSpacing: 0.02, shadow: { x: 0, y: 1, color: "#000000" } },
    ],
  },
  news: {
    base: { font: "IBM Plex Sans KR", size: 46, weight: 700, posY: 0.84, align: "left", defaultAnimation: anim("slide-up-in", "fade-out", "none", "none", 0.3) },
    list: [
      { name: "뉴스 하단바", ...box("#0B3D91", 14), color: "#FFFFFF" },
      { name: "속보 레드", ...box("#D90429", 14), color: "#FFFFFF", font: "Gothic A1", weight: 900 },
      { name: "정보 화이트바", ...box("#FFFFFF", 14), color: "#0B3D91" },
      { name: "데이터 그레이", ...box("#1F2937E6", 12), color: "#F9FAFB", weight: 500, size: 42 },
      { name: "경제 그린", ...box("#065F46", 14), color: "#D1FAE5" },
      { name: "팩트 체크", ...box("#FDE68A", 12), color: "#1F2937", weight: 700 },
      { name: "출처 표기", color: "#E5E7EB", mode: "plain", ...sh(1, 1, "#000000"), weight: 400, size: 32, posY: 0.94, align: "right" },
      { name: "헤드라인 센터", ...box("#111111", 16), color: "#FFFFFF", align: "center", font: "Gothic A1", weight: 900, size: 54, posY: 0.15 },
      { name: "날씨 블루", ...box("#38BDF8", 12), color: "#082F49", weight: 600 },
      { name: "인포 오렌지", ...box("#FF8A5B", 12), color: "#111111", weight: 600, size: 44 },
    ],
  },
  minimal: {
    base: { font: "IBM Plex Sans KR", size: 42, weight: 400, posY: 0.85, mode: "plain", shadow: null, defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.6) },
    list: [
      { name: "미니멀 화이트", color: "#FFFFFF", ...sh(0, 1, "#00000066") },
      { name: "미니멀 블랙", color: "#111111" },
      { name: "라이트 그레이", color: "#EAEAEA", weight: 400, size: 38, ...sh(0, 1, "#00000080") },
      { name: "에디토리얼 명조", color: "#FFFFFF", font: "Nanum Myeongjo", size: 44, ...sh(0, 1, "#00000080") },
      { name: "스몰 캡션", color: "#FFFFFF", size: 32, letterSpacing: 0.06, weight: 500, ...sh(0, 1, "#000000AA") },
      { name: "왼쪽 정렬", color: "#FFFFFF", align: "left", weight: 600, ...sh(0, 1, "#00000080") },
      { name: "화이트 페이퍼", ...box("#FFFFFF", 10), color: "#111111", weight: 500, size: 38 },
      { name: "잉크 블랙 박스", ...box("#111111", 10), color: "#F7F7F7", weight: 400, size: 38 },
      { name: "오렌지 액센트", color: "#FF8A5B", weight: 600, size: 40, ...sh(0, 1, "#00000080") },
      { name: "센터 타이틀", color: "#FFFFFF", weight: 300 + 300, size: 60, posY: 0.5, letterSpacing: -0.02, ...sh(0, 2, "#00000066") },
    ],
  },
  interview: {
    base: { font: "IBM Plex Sans KR", size: 48, weight: 600, posY: 0.84, ...ol(3, "#000000"), defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.3) },
    list: [
      { name: "인터뷰 기본", color: "#FFFFFF" },
      { name: "인터뷰 옐로", color: "#FFF27A", size: 56 },
      { name: "질문자 하늘", color: "#A7E0FF", font: "Gothic A1", weight: 700 },
      { name: "답변 화이트 박스", ...box("#000000B3", 12), color: "#FFFFFF", weight: 500 },
      { name: "이름표 오렌지", ...box("#FF8A5B", 10), color: "#FFFFFF", align: "left", posY: 0.7, size: 40, weight: 700 },
      { name: "이름표 블랙", ...box("#111111", 10), color: "#FFFFFF", align: "left", posY: 0.72, size: 38, weight: 600, letterSpacing: 0.03 },
      { name: "다큐 인터뷰", color: "#F0F0F0", mode: "plain", ...sh(0, 2, "#000000CC"), font: "Gowun Dodum", weight: 400, size: 46 },
      { name: "두꺼운 인터뷰", color: "#FFFFFF", ...ol(6, "#111111"), weight: 700, size: 54 },
      { name: "그린 코멘트", color: "#D8FFD1", ...ol(3, "#0D3B0A"), font: "Sunflower", weight: 700 },
      { name: "핑크 코멘트", color: "#FFE0EF", ...ol(3, "#4A0D2B"), font: "Jua", weight: 400, size: 50 },
    ],
  },
  docu: {
    base: { font: "Song Myung", size: 46, weight: 400, posY: 0.85, mode: "plain", ...sh(0, 2, "#000000CC"), defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.8) },
    list: [
      { name: "다큐 내레이션", color: "#F2F2F2" },
      { name: "역사 세피아", color: "#F3E1C0", font: "Nanum Myeongjo", weight: 400 },
      { name: "자연 그린", color: "#E3F5D8", font: "Gowun Dodum" },
      { name: "연도 표기", color: "#FFFFFF", font: "Gothic A1", weight: 900, size: 88, letterSpacing: 0.04, posY: 0.45, defaultAnimation: anim("fade-in", "fade-out", "none", "typewriter", 0.8) },
      { name: "지명 라벨", ...box("#00000099", 10), color: "#FFFFFF", font: "IBM Plex Sans KR", weight: 500, size: 36, align: "left", posY: 0.12, letterSpacing: 0.05 },
      { name: "탐사 블루", color: "#CFE3FF", font: "IBM Plex Sans KR", weight: 500, size: 42 },
      { name: "기록 명조 굵게", color: "#FFFFFF", font: "Nanum Myeongjo", weight: 800, size: 50 },
      { name: "증언 인용", color: "#FFF6D5", font: "Yeon Sung", size: 54 },
      { name: "아카이브 박스", ...box("#2B2B2BCC", 12), color: "#E8E3D3", font: "Song Myung", size: 44 },
      { name: "블랙 다큐", color: "#111111", font: "Gothic A1", weight: 700, size: 44, shadow: { x: 0, y: 2, color: "#FFFFFF99" } },
    ],
  },
  typo: {
    base: { font: "Gothic A1", size: 76, weight: 900, posY: 0.5, mode: "plain", shadow: null, letterSpacing: -0.03, defaultAnimation: anim("slide-up-in", "slide-up-out", "none", "stagger", 0.5) },
    list: [
      { name: "볼드 화이트", color: "#FFFFFF" },
      { name: "볼드 블랙", color: "#111111", size: 66 },
      { name: "오렌지 스테이트먼트", color: "#FF8A5B", size: 84 },
      { name: "타이트 레터", color: "#FFFFFF", letterSpacing: -0.08, size: 92 },
      { name: "와이드 레터", color: "#FFFFFF", letterSpacing: 0.3, weight: 700, size: 54 },
      { name: "아웃라인 타입", color: "#FFFFFF00", ...ol(3, "#FFFFFF"), size: 96 },
      { name: "스택 레프트", color: "#FFFFFF", align: "left", lineHeight: 1.0, size: 88 },
      { name: "블록 블랙", ...box("#111111", 18), color: "#FFFFFF", size: 64 },
      { name: "블록 화이트", ...box("#FFFFFF", 18), color: "#111111", size: 70, letterSpacing: -0.05 },
      { name: "웨이브 타입", color: "#FFFFFF", font: "Black Han Sans", weight: 400, size: 90, defaultAnimation: anim("fade-in", "fade-out", "none", "wave", 0.6, true) },
    ],
  },
  mood: {
    base: { font: "Gowun Dodum", size: 46, weight: 400, posY: 0.78, mode: "plain", ...sh(0, 2, "#00000066"), defaultAnimation: anim("blur-in", "fade-out", "none", "none", 1.0) },
    list: [
      { name: "새벽 감성", color: "#E8ECFF" },
      { name: "노을 감성", color: "#FFD8C2", font: "Nanum Myeongjo" },
      { name: "필름 감성", color: "#F5EBD7", font: "Song Myung", letterSpacing: 0.06 },
      { name: "손글씨 감성", color: "#FFFFFF", font: "Nanum Pen Script", size: 70 },
      { name: "봄 벚꽃", color: "#FFE1EA", font: "Yeon Sung", size: 56 },
      { name: "겨울 하늘", color: "#DDF2FF", font: "IBM Plex Sans KR", weight: 400, size: 40, letterSpacing: 0.1 },
      { name: "타자기 감성", color: "#FFFFFF", font: "IBM Plex Sans KR", weight: 400, size: 40, defaultAnimation: anim("fade-in", "fade-out", "none", "typewriter", 0.6) },
      { name: "라벤더 무드", color: "#E9D8FF", font: "Sunflower", weight: 500 },
      { name: "흑백 감성 박스", ...box("#FFFFFFD9", 10), color: "#222222", font: "Nanum Myeongjo", size: 40 },
      { name: "별빛 플로트", color: "#FFF8D6", font: "Song Myung", defaultAnimation: anim("fade-in", "fade-out", "float", "none", 1.2, true), size: 50 },
    ],
  },
  travel: {
    base: { font: "Jua", size: 60, weight: 400, posY: 0.8, ...ol(4, "#0B2545"), defaultAnimation: anim("slide-up-in", "fade-out", "none", "none", 0.5) },
    list: [
      { name: "여행 스카이", color: "#FFFFFF", ...ol(4, "#0077B6") },
      { name: "해변 민트", color: "#E0FFF8", ...ol(4, "#0F766E") },
      { name: "선셋 오렌지", color: "#FFE8D6", ...ol(4, "#C2410C") },
      { name: "도시 이름 와이드", color: "#FFFFFF", font: "Gothic A1", weight: 900, size: 96, letterSpacing: 0.2, ...ol(3, "#00000066"), posY: 0.4 },
      { name: "여권 스탬프", ...box("#B91C1C", 12), color: "#FFF1E6", font: "Gugi", size: 54 },
      { name: "엽서 손글씨", color: "#FFFFFF", font: "Nanum Pen Script", size: 84, ...ol(3, "#3F2A14") },
      { name: "지도 라벨", ...box("#FFFFFF", 10), color: "#0B2545", font: "IBM Plex Sans KR", weight: 700, size: 40, align: "left", posY: 0.12 },
      { name: "숲 그린", color: "#F0FFE8", ...ol(4, "#166534"), font: "Sunflower", weight: 700, size: 54 },
      { name: "로드트립 옐로", color: "#FFE14D", ...ol(5, "#1F1300"), font: "Do Hyeon", size: 66 },
      { name: "설산 블루", color: "#F0F9FF", ...ol(3, "#1E3A8A"), font: "Gowun Dodum", size: 52, ...sh(0, 3, "#1E3A8A88") },
    ],
  },
  edu: {
    base: { font: "IBM Plex Sans KR", size: 48, weight: 600, posY: 0.84, ...ol(4, "#111111"), defaultAnimation: anim("fade-in", "fade-out", "none", "none", 0.3) },
    list: [
      { name: "강의 기본", color: "#FFFFFF" },
      { name: "핵심 용어 옐로", color: "#FFF7D6", ...ol(5, "#1E293B"), highlight: "#FFD400", defaultAnimation: anim("fade-in", "fade-out", "none", "highlighter", 0.4) },
      { name: "칠판 그린", ...box("#1F4D3A", 14), color: "#F4F1DE", font: "Nanum Pen Script", weight: 400, size: 64 },
      { name: "화이트보드", ...box("#FFFFFF", 14), color: "#1E3A8A", font: "Gothic A1", weight: 700 },
      { name: "단계 번호", ...box("#FF8A5B", 12), color: "#FFFFFF", size: 44, align: "left", posY: 0.14, weight: 700 },
      { name: "공식 박스", ...box("#0F172A", 14), color: "#93C5FD", font: "IBM Plex Sans KR", weight: 500, size: 44 },
      { name: "요점 정리", color: "#111111", ...ol(5, "#FFFFFF"), font: "Do Hyeon", weight: 400, size: 56 },
      { name: "주의 레드", color: "#FFFFFF", ...ol(5, "#B91C1C"), font: "Gothic A1", weight: 900 },
      { name: "튜토리얼 블루", color: "#E0F2FE", ...ol(4, "#075985"), font: "Sunflower", weight: 700 },
      { name: "노트 필기", ...box("#FEF9C3", 12), color: "#3F3F46", font: "Yeon Sung", weight: 400, size: 54 },
    ],
  },
};

export const PRESETS: CaptionPreset[] = CATEGORIES.flatMap((cat) => {
  const r = RECIPES[cat.key];
  return r.list.map((item, i) => make(cat, i, r.base, item));
});

export const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));
export const DEFAULT_PRESET_ID = "v-broadcast-04";

export function getPreset(id: string | undefined): CaptionPreset {
  return (id && PRESET_BY_ID.get(id)) || PRESET_BY_ID.get(DEFAULT_PRESET_ID)!;
}

export function presetSignature(p: CaptionPreset): string {
  return JSON.stringify([p.font, p.weight, Math.round(p.size / 2), p.color.toUpperCase(), p.mode, p.bg?.toUpperCase(), p.boxPad, p.outline && [p.outline.width, p.outline.color.toUpperCase()], p.shadow && [p.shadow.x, p.shadow.y, p.shadow.color.toUpperCase()], p.letterSpacing, p.lineHeight, p.align, p.highlight.toUpperCase()]);
}

/** Returns a list of problems; empty means 200 valid, mutually distinct presets. */
export function verifyPresets(): string[] {
  const problems: string[] = [];
  if (PRESETS.length !== 200) problems.push(`expected 200 presets, got ${PRESETS.length}`);
  const v = PRESETS.filter((p) => p.group === "variety").length;
  if (v !== 100) problems.push(`expected 100 variety presets, got ${v}`);
  const seen = new Map<string, string>();
  const ids = new Set<string>();
  for (const p of PRESETS) {
    if (ids.has(p.id)) problems.push(`duplicate id ${p.id}`);
    ids.add(p.id);
    const sig = presetSignature(p);
    if (seen.has(sig)) problems.push(`${p.id} looks identical to ${seen.get(sig)}`);
    seen.set(sig, p.id);
    // within a category, at least two of (font, color, mode/bg, outline color) must differ
  }
  for (const cat of CATEGORIES) {
    const list = PRESETS.filter((p) => p.category === cat.key);
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const diffs = [a.font !== b.font, a.color !== b.color, a.mode !== b.mode || a.bg !== b.bg, (a.outline?.color ?? "") !== (b.outline?.color ?? ""), (a.shadow?.color ?? "") !== (b.shadow?.color ?? "") || (a.shadow?.x ?? 0) !== (b.shadow?.x ?? 0), Math.abs(a.size - b.size) >= 8, a.letterSpacing !== b.letterSpacing, a.align !== b.align, a.highlight !== b.highlight, a.weight !== b.weight].filter(Boolean).length;
        if (diffs < 2) problems.push(`${a.id} and ${b.id} differ in fewer than 2 visual properties`);
      }
  }
  return problems;
}
