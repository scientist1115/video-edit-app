import type { ColorGrade } from "./types";

// Color grades are expressed once as numeric parameters and compiled both into
// a CSS filter (preview) and an FFmpeg filter chain (render).
export interface ColorPreset {
  id: string;
  name: string;
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  hue?: number; // degrees
  sepia?: number; // 0..1
  description: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { id: "natural", name: "자연스럽게", brightness: 0, contrast: 1, saturation: 1, temperature: 0, description: "원본 색 유지" },
  { id: "bright", name: "밝고 화사하게", brightness: 0.06, contrast: 1.05, saturation: 1.15, temperature: 0.05, description: "브이로그, 일상" },
  { id: "vivid", name: "선명하게", brightness: 0.02, contrast: 1.15, saturation: 1.4, temperature: 0, description: "예능, 쇼츠" },
  { id: "cinematic", name: "시네마틱", brightness: -0.03, contrast: 1.18, saturation: 0.85, temperature: -0.12, description: "영화 같은 차가운 톤" },
  { id: "warm", name: "따뜻하게", brightness: 0.02, contrast: 1.04, saturation: 1.08, temperature: 0.25, description: "감성, 여행" },
  { id: "cool", name: "차갑게", brightness: 0, contrast: 1.06, saturation: 0.95, temperature: -0.25, description: "도시, 테크" },
  { id: "film", name: "필름", brightness: 0.02, contrast: 0.92, saturation: 0.8, temperature: 0.12, sepia: 0.15, description: "빈티지 필름" },
  { id: "mono", name: "흑백", brightness: 0, contrast: 1.15, saturation: 0, temperature: 0, description: "흑백 다큐" },
  { id: "moody", name: "무디", brightness: -0.08, contrast: 1.22, saturation: 0.7, temperature: -0.05, description: "어둡고 진한 분위기" },
];

export function defaultGrade(presetId = "natural"): ColorGrade {
  const p = COLOR_PRESETS.find((c) => c.id === presetId) ?? COLOR_PRESETS[0];
  return { preset: p.id, brightness: p.brightness, contrast: p.contrast, saturation: p.saturation, temperature: p.temperature };
}

function presetOf(g: ColorGrade) {
  return COLOR_PRESETS.find((c) => c.id === g.preset);
}

/** CSS filter that mirrors the FFmpeg chain below as closely as CSS allows. */
export function gradeToCss(g: ColorGrade): string {
  const p = presetOf(g);
  const parts = [
    `brightness(${(1 + g.brightness).toFixed(3)})`,
    `contrast(${g.contrast.toFixed(3)})`,
    `saturate(${g.saturation.toFixed(3)})`,
  ];
  if (p?.sepia) parts.push(`sepia(${p.sepia})`);
  // temperature: warm = slight sepia + hue to orange; cool = hue toward blue
  if (g.temperature > 0.01) parts.push(`sepia(${(g.temperature * 0.35).toFixed(3)})`);
  if (g.temperature < -0.01) parts.push(`hue-rotate(${(g.temperature * 18).toFixed(1)}deg)`);
  return parts.join(" ");
}

/** FFmpeg filter fragment (comma-separated) for one clip. */
export function gradeToFfmpeg(g: ColorGrade): string {
  const p = presetOf(g);
  const f: string[] = [];
  f.push(`eq=brightness=${g.brightness.toFixed(3)}:contrast=${g.contrast.toFixed(3)}:saturation=${g.saturation.toFixed(3)}`);
  if (Math.abs(g.temperature) > 0.01) {
    const t = g.temperature;
    // shift shadows/mids toward orange (warm) or teal (cool)
    f.push(`colorbalance=rs=${(t * 0.25).toFixed(3)}:bs=${(-t * 0.25).toFixed(3)}:rm=${(t * 0.18).toFixed(3)}:bm=${(-t * 0.18).toFixed(3)}`);
  }
  if (p?.sepia) {
    const s = p.sepia;
    f.push(`colorchannelmixer=rr=${(1 - 0.607 * s).toFixed(3)}:rg=${(0.769 * s).toFixed(3)}:rb=${(0.189 * s).toFixed(3)}:gr=${(0.349 * s).toFixed(3)}:gg=${(1 - 0.314 * s).toFixed(3)}:gb=${(0.168 * s).toFixed(3)}:br=${(0.272 * s).toFixed(3)}:bg=${(0.534 * s).toFixed(3)}:bb=${(1 - 0.869 * s).toFixed(3)}`);
  }
  return f.join(",");
}
