// Shared data model for AI Creative Studio. Everything a project needs to be
// restored (timeline, caption rich text, presets, animation, audio, render
// settings, chat history) lives in this structure and is saved as JSON.

export type MediaKind = "video" | "audio" | "image";

export type JobStatus =
  | "queued"
  | "analyzing"
  | "planning"
  | "editing"
  | "rendering"
  | "done"
  | "failed"
  | "canceled";

export interface MediaMeta {
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasAudio: boolean;
  hasVideo: boolean;
  bitrate?: number;
  rotation?: number;
  format?: string;
}

export interface SceneInfo {
  start: number;
  end: number;
  thumb?: string; // storage-relative path
  description?: string;
  subjects?: string[];
  mood?: string;
  highlight?: number; // 0..1, how strong a moment this is
  captionArea?: "top" | "bottom" | "center";
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface MediaAnalysis {
  scenes: SceneInfo[];
  silences: { start: number; end: number }[];
  energy: number[]; // RMS dBFS per 0.5s window
  peaks: number[]; // timestamps of loud moments
  transcript: TranscriptSegment[];
  transcriptStatus: "done" | "unavailable" | "failed" | "skipped" | "pending";
  transcriptNote?: string;
  visionStatus: "done" | "unavailable" | "failed" | "skipped" | "pending";
  visionNote?: string;
  summary?: string;
  mood?: string;
  analyzedAt: number;
}

export interface MediaAsset {
  id: string;
  kind: MediaKind;
  name: string;
  size: number;
  mime: string;
  createdAt: number;
  status: "uploading" | "processing" | "ready" | "failed";
  error?: string;
  original: string; // storage-relative path of the untouched upload
  proxy?: string; // low-res preview file
  thumb?: string;
  waveform?: number[]; // 0..1 peaks for the timeline
  meta?: MediaMeta;
  analysis?: MediaAnalysis;
  jobId?: string;
  libraryId?: string; // when the asset comes from the music library
  contentHash?: string; // sampled content hash, used to drop duplicate uploads
}

export interface Transition {
  type: "cut" | "fade" | "dissolve" | "slideleft" | "slideup" | "wipeleft" | "zoomin" | "fadeblack" | "fadewhite";
  duration: number;
}

export interface ColorGrade {
  preset: string; // id in COLOR_PRESETS
  brightness: number; // -1..1 (0 = none)
  contrast: number; // 0..2 (1 = none)
  saturation: number; // 0..3 (1 = none)
  temperature: number; // -1..1 warm/cool shift
}

export interface VideoClip {
  id: string;
  mediaId: string;
  in: number; // source seconds
  out: number; // source seconds
  zoom: number; // 1 = cover-fit
  focusX: number; // 0..1 crop focus
  focusY: number;
  volume: number; // 0..1 source audio
  transition?: Transition; // transition INTO this clip from the previous one
  color: ColorGrade;
  label?: string;
}

export interface CaptionAnimation {
  in: string; // animation id or "none"
  out: string;
  emphasis: string; // looped / mid animation id or "none"
  char: string; // per-character animation id or "none"
  duration: number; // seconds, 0.2..1.5
  loop: boolean;
}

export interface CaptionBox {
  x: number; // 0..1 center of the caption block, relative to frame
  y: number;
  width: number; // 0..1 max width
}

// A Tiptap/ProseMirror JSON document. We keep it opaque but typed loosely.
export interface RichDoc {
  type: "doc";
  content?: RichNode[];
}
export interface RichNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: RichNode[];
}

export interface Caption {
  id: string;
  start: number; // timeline seconds
  end: number;
  doc: RichDoc;
  presetId: string;
  animation: CaptionAnimation;
  box: CaptionBox;
  sizeScale: number; // multiplies preset font size
}

export type AudioSource =
  | { type: "media"; mediaId: string }
  | { type: "synth"; sfxId: string };

export interface AudioClip {
  id: string;
  source: AudioSource;
  start: number; // timeline seconds
  end: number;
  offset: number; // seconds into the source
  volume: number; // 0..1
  fadeIn: number;
  fadeOut: number;
  auto?: boolean; // created by Auto-SFX
  label?: string;
}

export interface Timeline {
  video: VideoClip[];
  captions: Caption[];
  music: AudioClip[];
  sfx: AudioClip[];
}

export interface OutputSettings {
  aspect: "9:16" | "16:9" | "1:1" | "4:5" | "source";
  width: number;
  height: number;
  fps: number;
  quality: "draft" | "standard" | "high";
  autoSfx: boolean;
  loudnorm: boolean;
}

export type ChatRole = "user" | "assistant" | "system";

export interface ChatAttachment {
  mediaId: string;
  name: string;
  kind: MediaKind;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  createdAt: number;
  text: string;
  kind?: "text" | "analysis" | "question" | "plan" | "progress" | "render" | "error" | "review";
  attachments?: ChatAttachment[];
  options?: string[]; // quick replies for questions
  data?: unknown; // card payload (analysis, plan, progress steps, render)
  model?: string; // model that produced it, for transparency
  source?: "ai" | "rules"; // whether an LLM or the built-in rule engine produced it
}

export interface InterviewState {
  answers: { question: string; answer: string; key?: string }[];
  pendingQuestion?: { question: string; key?: string; options?: string[] };
  done: boolean;
}

export interface EditPlan {
  id: string;
  createdAt: number;
  title: string;
  summary: string;
  targetDuration: number;
  format: OutputSettings["aspect"];
  steps: string[];
  commands: unknown[]; // validated against EditCommand schema before execution
  status: "proposed" | "approved" | "applied" | "rejected";
  source: "ai" | "rules";
  model?: string;
}

export interface RenderRecord {
  id: string;
  jobId: string;
  createdAt: number;
  status: JobStatus;
  file?: string;
  size?: number;
  duration?: number;
  settings: OutputSettings;
  timelineHash: string;
  error?: string;
}

export type ProjectPhase =
  | "intake"
  | "analyzing"
  | "interview"
  | "plan_review"
  | "editing"
  | "ready";

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  phase: ProjectPhase;
  brief: string; // the user's original request
  media: MediaAsset[];
  timeline: Timeline;
  output: OutputSettings;
  chat: ChatMessage[];
  interview: InterviewState;
  plans: EditPlan[];
  renders: RenderRecord[];
  editLog: { at: number; summary: string; commands: number; source: string }[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  phase: ProjectPhase;
  thumb?: string;
  mediaCount: number;
  renderCount: number;
}

export interface Job {
  id: string;
  type: "analyze" | "render" | "music-analyze";
  projectId?: string;
  mediaId?: string;
  libraryId?: string;
  status: JobStatus;
  progress: number; // 0..1
  stage: string; // human-readable current step
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  attempts: number;
  error?: string;
  log: { at: number; msg: string; level: "info" | "warn" | "error" }[];
  payload?: Record<string, unknown>;
  result?: Record<string, unknown>;
}

export interface LibraryTrack {
  id: string;
  name: string;
  file: string; // storage-relative
  size: number;
  mime: string;
  format: string;
  duration: number;
  favorite: boolean;
  createdAt: number;
  rightsConfirmed: boolean;
  features?: { loudness: number; energy: number; tempo?: number; dynamics: number };
  status: "processing" | "ready" | "failed";
  error?: string;
}
