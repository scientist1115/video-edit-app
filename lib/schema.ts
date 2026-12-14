// Edit command schema. Every command produced by the AI (or the rule-based
// planner) is validated here before the edit engine is allowed to run it.
import { z } from "zod";

const num = z.coerce.number().refine(Number.isFinite, "must be a finite number");
const time = num.min(0).max(6 * 3600);
const ref = z.union([z.string().min(1), z.coerce.number().int().min(0)]);

export const TransitionSchema = z.object({
  type: z.enum(["cut", "fade", "dissolve", "slideleft", "slideup", "wipeleft", "zoomin", "fadeblack", "fadewhite"]),
  duration: num.min(0).max(2).default(0.4),
});

const AnimPatch = z.object({
  in: z.string().optional(),
  out: z.string().optional(),
  emphasis: z.string().optional(),
  char: z.string().optional(),
  duration: num.min(0.2).max(1.5).optional(),
  loop: z.boolean().optional(),
}).partial();

const ColorFields = {
  preset: z.string().optional(),
  brightness: num.min(-1).max(1).optional(),
  contrast: num.min(0).max(2).optional(),
  saturation: num.min(0).max(3).optional(),
  temperature: num.min(-1).max(1).optional(),
};

const Position = z.union([z.enum(["top", "center", "bottom"]), num.min(0).max(1)]);

export const EditCommandSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_output"), aspect: z.enum(["9:16", "16:9", "1:1", "4:5", "source"]).optional(), fps: num.min(12).max(60).optional(), quality: z.enum(["draft", "standard", "high"]).optional() }),
  z.object({ op: z.literal("clear"), tracks: z.array(z.enum(["video", "captions", "music", "sfx"])).default(["video", "captions", "music", "sfx"]) }),
  z.object({ op: z.literal("add_clip"), mediaId: z.string(), in: time, out: time, index: z.coerce.number().int().min(0).optional(), zoom: num.min(1).max(4).optional(), focusX: num.min(0).max(1).optional(), focusY: num.min(0).max(1).optional(), volume: num.min(0).max(1).optional(), transition: TransitionSchema.optional(), color: z.string().optional(), label: z.string().max(80).optional() }),
  z.object({ op: z.literal("update_clip"), clip: ref, in: time.optional(), out: time.optional(), zoom: num.min(1).max(4).optional(), focusX: num.min(0).max(1).optional(), focusY: num.min(0).max(1).optional(), volume: num.min(0).max(1).optional(), transition: TransitionSchema.optional(), label: z.string().max(80).optional() }),
  z.object({ op: z.literal("remove_clip"), clip: ref }),
  z.object({ op: z.literal("move_clip"), clip: ref, to: z.coerce.number().int().min(0) }),
  z.object({ op: z.literal("set_color"), target: z.union([z.literal("all"), ref]).default("all"), ...ColorFields }),
  z.object({ op: z.literal("add_caption"), text: z.string().min(1).max(200), start: time.optional(), end: time.optional(), source: z.object({ mediaId: z.string(), start: time, end: time }).optional(), emphasis: z.array(z.string()).max(8).optional(), presetId: z.string().optional(), animation: AnimPatch.optional(), position: Position.optional(), sizeScale: num.min(0.4).max(2.5).optional() }),
  z.object({ op: z.literal("update_caption"), caption: ref, text: z.string().min(1).max(200).optional(), start: time.optional(), end: time.optional(), emphasis: z.array(z.string()).max(8).optional(), presetId: z.string().optional(), animation: AnimPatch.optional(), position: Position.optional(), sizeScale: num.min(0.4).max(2.5).optional() }),
  z.object({ op: z.literal("remove_caption"), caption: ref }),
  z.object({ op: z.literal("style_all_captions"), presetId: z.string(), animation: AnimPatch.optional(), position: Position.optional() }),
  z.object({ op: z.literal("auto_captions"), presetId: z.string().optional(), maxChars: z.coerce.number().int().min(6).max(40).default(16), emphasis: z.array(z.string()).max(30).optional(), animation: AnimPatch.optional(), position: Position.optional() }),
  z.object({ op: z.literal("add_music"), trackId: z.string().optional(), mediaId: z.string().optional(), start: time.default(0), end: time.optional(), offset: time.default(0), volume: num.min(0).max(1).default(0.35), fadeIn: num.min(0).max(10).default(1), fadeOut: num.min(0).max(10).default(1.5) }).refine((v) => v.trackId || v.mediaId, "trackId or mediaId required"),
  z.object({ op: z.literal("add_sfx"), sfxId: z.string().optional(), mediaId: z.string().optional(), at: time, volume: num.min(0).max(1).default(0.5), duration: num.min(0.05).max(10).optional() }).refine((v) => v.sfxId || v.mediaId, "sfxId or mediaId required"),
  z.object({ op: z.literal("remove_audio"), clip: z.string() }),
  z.object({ op: z.literal("set_clip_volume"), target: z.union([z.literal("all"), ref]).default("all"), volume: num.min(0).max(1) }),
  z.object({ op: z.literal("set_auto_sfx"), enabled: z.boolean() }),
]);

export type EditCommand = z.infer<typeof EditCommandSchema>;

export interface ValidationReport {
  valid: EditCommand[];
  rejected: { index: number; command: unknown; error: string }[];
}

export function validateCommands(raw: unknown): ValidationReport {
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { commands?: unknown[] }).commands) ? (raw as { commands: unknown[] }).commands : [];
  const valid: EditCommand[] = [];
  const rejected: ValidationReport["rejected"] = [];
  arr.forEach((c, index) => {
    const r = EditCommandSchema.safeParse(c);
    if (r.success) valid.push(r.data);
    else rejected.push({ index, command: c, error: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  });
  return { valid, rejected };
}

export const PlanSchema = z.object({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(2000),
  targetDuration: num.min(1).max(3 * 3600),
  format: z.enum(["9:16", "16:9", "1:1", "4:5", "source"]),
  steps: z.array(z.string().min(1).max(300)).min(1).max(20),
  commands: z.array(z.unknown()).min(1).max(400),
});

export const InterviewReplySchema = z.object({
  done: z.boolean(),
  question: z.string().max(400).optional(),
  key: z.string().max(40).optional(),
  options: z.array(z.string().max(60)).max(6).optional(),
  note: z.string().max(600).optional(),
});

export const CommandSchemaDoc = `
편집 명령(JSON 배열 원소)의 형식:
- {"op":"set_output","aspect":"9:16|16:9|1:1|4:5|source","fps":30}
- {"op":"clear","tracks":["video","captions","music","sfx"]}
- {"op":"add_clip","mediaId":"<id>","in":초,"out":초,"zoom":1~4,"focusX":0~1,"focusY":0~1,"volume":0~1,"transition":{"type":"cut|fade|dissolve|slideleft|slideup|wipeleft|zoomin|fadeblack|fadewhite","duration":0.4},"color":"<컬러 프리셋 id>","label":"설명"}
- {"op":"update_clip","clip":<인덱스 또는 clipId>, ...바꿀 필드}
- {"op":"remove_clip","clip":<인덱스|clipId>}  {"op":"move_clip","clip":<인덱스|clipId>,"to":<새 인덱스>}
- {"op":"set_color","target":"all"|<인덱스|clipId>,"preset":"<컬러 프리셋 id>"}
- {"op":"add_caption","text":"자막","start":타임라인초,"end":타임라인초,"emphasis":["강조 단어"],"presetId":"<자막 프리셋 id>","animation":{"in":"pop-in","out":"fade-out","emphasis":"none","char":"none","duration":0.4},"position":"top|center|bottom"}
  (원본 기준 시간을 알면 start/end 대신 "source":{"mediaId":"<id>","start":초,"end":초})
- {"op":"auto_captions","presetId":"<id>","maxChars":16,"emphasis":["강조할 단어"],"animation":{...}}  ← 음성 전사로 자막 자동 생성
- {"op":"update_caption","caption":<인덱스|captionId>, ...}  {"op":"remove_caption","caption":...}
- {"op":"style_all_captions","presetId":"<id>","animation":{...}}
- {"op":"add_music","trackId":"<음악 라이브러리 id>","start":0,"end":초,"volume":0~1,"fadeIn":1,"fadeOut":1.5}
- {"op":"add_sfx","sfxId":"thud|ding|pop|dudung|beep|boing|swoosh|click|typing|whoom","at":타임라인초,"volume":0~1}
- {"op":"set_clip_volume","target":"all","volume":0~1}  {"op":"set_auto_sfx","enabled":true}
`;
