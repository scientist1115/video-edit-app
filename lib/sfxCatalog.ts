// Built-in synthesized sound effects (Web Audio recipes live in client/sfxSynth.ts).
export interface SfxDef {
  id: string;
  name: string;
  category: "reaction" | "transition";
  duration: number;
  description: string;
}

export const SFX: SfxDef[] = [
  { id: "thud", name: "쿵!", category: "reaction", duration: 0.7, description: "묵직한 저음 충격" },
  { id: "ding", name: "띠링~", category: "reaction", duration: 1.1, description: "맑은 벨 소리" },
  { id: "pop", name: "뿅!", category: "reaction", duration: 0.25, description: "위로 튀는 짧은 팝" },
  { id: "dudung", name: "두둥!", category: "reaction", duration: 1.2, description: "긴장감 있는 두 번의 저음" },
  { id: "beep", name: "삐-", category: "reaction", duration: 0.9, description: "검열 비프음" },
  { id: "boing", name: "띠용~", category: "reaction", duration: 0.8, description: "스프링처럼 흔들리는 소리" },
  { id: "swoosh", name: "쉭~", category: "transition", duration: 0.45, description: "바람 가르는 전환음" },
  { id: "click", name: "찰칵", category: "transition", duration: 0.2, description: "카메라 셔터" },
  { id: "typing", name: "타닥타닥", category: "transition", duration: 1.0, description: "키보드 타이핑" },
  { id: "whoom", name: "웅~", category: "transition", duration: 0.9, description: "줌 인 상승음" },
];

export const SFX_BY_ID = new Map(SFX.map((s) => [s.id, s]));
