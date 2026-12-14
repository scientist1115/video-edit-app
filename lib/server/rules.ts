// Built-in rule engine. Used when no LLM is reachable (no API key, every free
// model rate-limited, …). Results produced here are always labelled
// "규칙 기반" in the UI so they are never mistaken for AI output.
import type { Project, InterviewState, MediaAsset, LibraryTrack } from "../types";
import type { EditCommand } from "../schema";
import { PRESETS } from "../presets";
import { duplicateMediaIds } from "../engine";

export interface Intent {
  platform?: string;
  aspect?: "9:16" | "16:9" | "1:1" | "4:5" | "source";
  targetDuration?: number;
  mood?: string;
  pace?: "fast" | "medium" | "slow";
  captionStyle?: "variety" | "vlog" | "cinematic" | "news" | "minimal" | "none";
  music?: boolean;
  sfx?: boolean;
  color?: string;
  transition?: string;
  hookFirst?: boolean;
  quality?: "draft" | "standard" | "high";
}

export function parseIntent(text: string, base: Intent = {}): Intent {
  const t = text.toLowerCase();
  const i: Intent = { ...base };
  if (/쇼츠|shorts|릴스|reels|틱톡|tiktok|세로/.test(t)) { i.platform = /릴스|reels/.test(t) ? "릴스" : /틱톡|tiktok/.test(t) ? "틱톡" : "유튜브 쇼츠"; i.aspect = "9:16"; }
  else if (/유튜브|youtube|가로|16:9/.test(t)) { i.platform = "유튜브"; i.aspect = "16:9"; }
  if (/정사각|1:1|인스타 피드/.test(t)) i.aspect = "1:1";
  if (/원본 비율/.test(t)) i.aspect = "source";
  const sec = t.match(/(\d+(?:\.\d+)?)\s*(초|sec|s\b)/);
  const min = t.match(/(\d+(?:\.\d+)?)\s*(분|min)/);
  if (sec || min) i.targetDuration = (min ? Number(min[1]) * 60 : 0) + (sec ? Number(sec[1]) : 0);
  if (/빠르|빠른|속도감|템포|지루하지 않|fast/.test(t)) i.pace = "fast";
  else if (/여유|천천|잔잔|느리|slow/.test(t)) i.pace = "slow";
  else if (/적당|보통|중간/.test(t)) i.pace = i.pace ?? "medium";
  if (/예능/.test(t)) i.captionStyle = "variety";
  else if (/브이로그|vlog|일상/.test(t)) i.captionStyle = "vlog";
  else if (/시네마틱|영화/.test(t)) i.captionStyle = "cinematic";
  else if (/뉴스|정보|강의|교육/.test(t)) i.captionStyle = "news";
  else if (/미니멀|깔끔/.test(t)) i.captionStyle = "minimal";
  if (/자막 ?(없|빼|필요 ?없)/.test(t)) i.captionStyle = "none";
  if (/(음악|bgm|배경음).*(없|빼|필요 ?없|x)/.test(t)) i.music = false;
  else if (/음악|bgm|배경음/.test(t)) i.music = true;
  if (/효과음.*(없|빼|필요 ?없)/.test(t)) i.sfx = false;
  else if (/효과음|sfx/.test(t)) i.sfx = true;
  if (/강렬|임팩트|훅|처음에.*(강|하이라이트)/.test(t)) i.hookFirst = true;
  if (/시네마틱|영화처럼|영화 ?같/.test(t)) i.color = "cinematic";
  else if (/따뜻|감성/.test(t)) i.color = "warm";
  else if (/선명|쨍|비비드/.test(t)) i.color = "vivid";
  else if (/흑백/.test(t)) i.color = "mono";
  else if (/자연스럽|그대로|보정 ?(없|안)/.test(t)) i.color = "natural";
  else if (/밝게|화사/.test(t)) i.color = "bright";
  else if (/차갑|시원/.test(t)) i.color = "cool";
  if (/신나|밝은|경쾌|유쾌|재밌|웃긴/.test(t)) i.mood = i.mood ?? "신나는";
  else if (/잔잔|감성|차분/.test(t)) i.mood = i.mood ?? "잔잔한";
  else if (/긴장|진지|웅장/.test(t)) i.mood = i.mood ?? "긴장감 있는";
  if (/4k|고화질|최고 화질/.test(t)) i.quality = "high";
  else if (/빠른 렌더|초안|저화질/.test(t)) i.quality = "draft";
  return i;
}

export function intentFromProject(p: Project): Intent {
  let i = parseIntent(p.brief);
  for (const a of p.interview.answers) i = parseIntent(a.answer, i);
  return i;
}

interface BankQ { key: string; question: string; options: string[]; known: (i: Intent) => boolean; when?: (i: Intent, p: Project) => boolean }

const BANK: BankQ[] = [
  { key: "platform", question: "완성된 영상은 어디에 올리실 건가요?", options: ["유튜브 쇼츠", "인스타 릴스", "틱톡", "일반 유튜브(가로)"], known: (i) => !!i.aspect },
  { key: "length", question: "최종 영상 길이는 어느 정도가 좋을까요?", options: ["15초", "30초", "60초", "원본 흐름 유지"], known: (i) => !!i.targetDuration },
  { key: "mood", question: "전체적인 분위기는 어떤 느낌이면 좋을까요?", options: ["신나고 유쾌하게", "잔잔하고 감성적으로", "긴장감 있게", "깔끔하고 정보 중심"], known: (i) => !!i.mood },
  { key: "pace", question: "편집 속도는 어떻게 할까요?", options: ["빠르게 컷 전환", "적당히", "여유 있게"], known: (i) => !!i.pace },
  { key: "highlight", question: "가장 강조하고 싶은 장면이나 순간이 있나요? 없으면 제가 분석한 하이라이트를 쓸게요.", options: ["알아서 골라줘"], known: () => false },
  { key: "keep", question: "원본에서 절대 빼면 안 되는 부분이 있나요?", options: ["없어요"], known: () => false },
  { key: "caption", question: "자막은 어떤 스타일이 좋을까요?", options: ["예능형", "브이로그형", "시네마틱형", "정보·뉴스형", "자막 없음"], known: (i) => !!i.captionStyle },
  { key: "motion", question: "자막 애니메이션은 얼마나 쓸까요?", options: ["화려하게", "적당히", "최소한으로"], known: () => false, when: (i) => i.captionStyle !== "none" },
  { key: "music", question: "배경음악은 넣을까요? 음악 라이브러리에 가져온 곡 중에서 분위기에 맞게 골라 드릴게요.", options: ["넣어줘", "필요 없어요"], known: (i) => i.music !== undefined },
  { key: "sfx", question: "효과음(쿵, 뿅, 쉭 등)을 적극적으로 쓸까요?", options: ["적극적으로", "조금만", "쓰지 않기"], known: (i) => i.sfx !== undefined },
  { key: "color", question: "색감은 어떻게 할까요?", options: ["자연스럽게", "영화처럼(시네마틱)", "따뜻하게", "선명하게"], known: (i) => !!i.color },
];

export function nextRuleQuestion(p: Project): { key: string; question: string; options: string[] } | null {
  const intent = intentFromProject(p);
  const asked = new Set(p.interview.answers.map((a) => a.key));
  for (const q of BANK) {
    if (asked.has(q.key)) continue;
    if (q.known(intent)) continue;
    if (q.when && !q.when(intent, p)) continue;
    return { key: q.key, question: q.question, options: q.options };
  }
  return null;
}

export function interviewEnough(st: InterviewState) {
  return st.answers.length >= 10;
}

// ---------------- rule-based edit planner ----------------

export function presetFor(style: Intent["captionStyle"], motion: string): string {
  const cat = style === "vlog" ? "vlog" : style === "cinematic" ? "cinematic" : style === "news" ? "news" : style === "minimal" ? "minimal" : "broadcast";
  const list = PRESETS.filter((p) => p.category === cat);
  if (motion === "화려하게" && style === "variety") return "v-emotion-05";
  return list[style === "variety" ? 3 : 0]?.id ?? "v-broadcast-04";
}

function scoreWindows(m: MediaAsset) {
  const a = m.analysis!;
  const dur = m.meta?.duration ?? 0;
  const energyAt = (s: number, e: number) => {
    const xs = a.energy.slice(Math.floor(s / 0.5), Math.ceil(e / 0.5));
    return xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : -60;
  };
  const scenes = a.scenes.length ? a.scenes : [{ start: 0, end: dur }];
  return scenes.map((s) => {
    const silent = a.silences.reduce((acc, z) => acc + Math.max(0, Math.min(s.end, z.end) - Math.max(s.start, z.start)), 0);
    const peaks = a.peaks.filter((t) => t >= s.start && t < s.end).length;
    const hasSpeech = a.transcript.some((t) => t.end > s.start && t.start < s.end);
    const score = (s.highlight ?? 0.4) * 2 + (energyAt(s.start, s.end) + 60) / 40 + peaks * 0.4 + (hasSpeech ? 0.5 : 0) - (silent / Math.max(0.1, s.end - s.start)) * 1.5;
    return { mediaId: m.id, start: s.start, end: s.end, score, silent };
  });
}

export function rulePlan(p: Project, library: LibraryTrack[]) {
  const intent = intentFromProject(p);
  const answers = Object.fromEntries(p.interview.answers.map((a) => [a.key ?? "", a.answer]));
  const dups = duplicateMediaIds(p);
  const videos = p.media.filter((m) => (m.kind === "video" || m.kind === "image") && m.status === "ready" && !dups.has(m.id));
  const commands: EditCommand[] = [];
  const steps: string[] = [];
  const aspect = intent.aspect ?? "9:16";
  commands.push({ op: "set_output", aspect, fps: 30, quality: intent.quality ?? "standard" });
  commands.push({ op: "clear", tracks: ["video", "captions", "music", "sfx"] });
  steps.push(`${aspect} 형식으로 설정`);

  const totalSrc = videos.reduce((s, m) => s + (m.meta?.duration ?? 0), 0);
  const keepAll = /원본 흐름/.test(answers.length ?? "");
  const target = intent.targetDuration ?? (keepAll ? totalSrc : aspect === "9:16" ? Math.min(30, totalSrc) : Math.min(90, totalSrc));
  const maxSeg = intent.pace === "fast" ? 3 : intent.pace === "slow" ? 7 : 4.5;
  const windows = videos.flatMap((m) => (m.kind === "image" ? [{ mediaId: m.id, start: 0, end: 3, score: 1, silent: 0 }] : m.analysis ? scoreWindows(m) : [{ mediaId: m.id, start: 0, end: m.meta?.duration ?? 0, score: 1, silent: 0 }]))
    .flatMap((w) => {
      // trim each window to maxSeg around its middle
      const len = w.end - w.start;
      if (len <= maxSeg) return [w];
      const parts = Math.ceil(len / maxSeg);
      return Array.from({ length: parts }, (_, k) => ({ ...w, start: w.start + (len * k) / parts, end: w.start + (len * (k + 1)) / parts, score: w.score - k * 0.05 }));
    })
    .filter((w) => w.end - w.start >= 0.8 && w.silent / (w.end - w.start) < 0.7);

  let picked: typeof windows = [];
  if (totalSrc <= target * 1.05) picked = windows;
  else {
    const byScore = [...windows].sort((a, b) => b.score - a.score);
    let acc = 0;
    for (const w of byScore) {
      if (acc >= target) break;
      picked.push(w);
      acc += w.end - w.start;
    }
  }
  const order = (a: (typeof windows)[0], b: (typeof windows)[0]) => videos.findIndex((m) => m.id === a.mediaId) - videos.findIndex((m) => m.id === b.mediaId) || a.start - b.start;
  picked.sort(order);
  if (intent.hookFirst || aspect === "9:16") {
    const best = [...picked].sort((a, b) => b.score - a.score)[0];
    if (best) picked = [best, ...picked.filter((w) => w !== best)];
    steps.push("가장 강렬한 장면을 맨 앞에 배치 (훅)");
  }
  const transition = intent.pace === "fast" ? "cut" : intent.pace === "slow" ? "dissolve" : "fade";
  picked.forEach((w, i) => {
    commands.push({ op: "add_clip", mediaId: w.mediaId, in: Math.round(w.start * 100) / 100, out: Math.round(w.end * 100) / 100, transition: i === 0 ? undefined : { type: transition as "cut", duration: transition === "cut" ? 0 : 0.4 }, zoom: intent.pace === "fast" && i % 3 === 2 ? 1.15 : 1 });
  });
  steps.push(`${picked.length}개 구간 선택 (목표 ${Math.round(target)}초, 무음·저에너지 구간 제외)`);

  commands.push({ op: "set_color", target: "all", preset: intent.color ?? "natural" });
  steps.push(`색감: ${intent.color ?? "natural"}`);

  const hasTranscript = videos.some((m) => m.analysis?.transcript.length);
  if (intent.captionStyle !== "none") {
    const presetId = presetFor(intent.captionStyle ?? "variety", answers.motion ?? "");
    if (hasTranscript) {
      commands.push({ op: "auto_captions", presetId, maxChars: aspect === "9:16" ? 14 : 24 });
      steps.push("음성 전사 기반 자막 생성");
    } else steps.push("음성 전사 결과가 없어 자막은 직접 추가가 필요합니다");
  }
  const wantsMusic = intent.music !== false && !/필요 없/.test(answers.music ?? "");
  const tracks = library.filter((t) => t.status === "ready");
  if (wantsMusic && tracks.length) {
    const wantEnergy = intent.mood === "신나는" || intent.pace === "fast" ? 0.8 : intent.mood === "잔잔한" ? 0.3 : 0.55;
    const best = [...tracks].sort((a, b) => Math.abs((a.features?.energy ?? 0.5) - wantEnergy) - Math.abs((b.features?.energy ?? 0.5) - wantEnergy))[0];
    commands.push({ op: "add_music", trackId: best.id, start: 0, offset: 0, volume: hasTranscript ? 0.22 : 0.45, fadeIn: 1, fadeOut: 2 });
    steps.push(`배경음악: ${best.name} (에너지 ${best.features?.energy ?? "?"})`);
  } else if (wantsMusic) steps.push("음악 라이브러리가 비어 있어 배경음악은 가져온 뒤 추가할 수 있습니다");
  const sfxOn = intent.sfx !== false && !/쓰지 않/.test(answers.sfx ?? "");
  commands.push({ op: "set_auto_sfx", enabled: sfxOn });
  // explicit request for SFX: a hook hit at the start and a whoosh where the
  // footage moves to a different source file (a real scene change), sparsely:
  // at least 20 s apart and at most ~1 per 20 s of video, so it never turns into a loop.
  if (sfxOn && (intent.sfx === true || /적극/.test(answers.sfx ?? "")) && picked.length > 1) {
    const overlap = transition === "cut" ? 0 : 0.4;
    let t = 0, lastAt = 0, count = 0;
    const totalLen = picked.reduce((a, w) => a + (w.end - w.start), 0);
    const cap = Math.max(1, Math.floor(totalLen / 20));
    commands.push({ op: "add_sfx", sfxId: "dudung", at: 0, volume: 0.5 });
    for (let i = 0; i < picked.length - 1; i++) {
      t += picked[i].end - picked[i].start - overlap;
      if (picked[i + 1].mediaId === picked[i].mediaId) continue;
      if (t - lastAt < 20 || count >= cap) continue;
      commands.push({ op: "add_sfx", sfxId: "swoosh", at: Math.max(0, Math.round((t - 0.15) * 100) / 100), volume: 0.4 });
      lastAt = t; count++;
    }
    steps.push(count ? `오프닝에 두둥, 장면이 바뀌는 곳 ${count}곳에 쉭 효과음 (20초 이상 간격)` : "오프닝에 두둥 효과음");
  }
  return { title: `${intent.platform ?? "영상"} 편집 계획`, summary: `목표 길이 약 ${Math.round(target)}초, ${intent.pace === "fast" ? "빠른" : intent.pace === "slow" ? "여유 있는" : "적당한"} 템포의 편집입니다.`, targetDuration: target, format: aspect, steps, commands };
}
