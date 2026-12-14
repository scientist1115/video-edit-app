"use client";
import { useEffect, useMemo, useState } from "react";
import { useEditor, EditorContent, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextStyle, FontSize } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import { FontFamily } from "@tiptap/extension-font-family";
import { Highlight } from "@tiptap/extension-highlight";
import { TextAlign } from "@tiptap/extension-text-align";
import type { Caption, Project } from "@/lib/types";
import { studio, transport } from "@/lib/client/store";
import { FONTS } from "@/lib/fonts";
import { getPreset } from "@/lib/presets";
import { docToPlainText } from "@/lib/captionLayout";
import { fmtTime } from "@/lib/timeline";

const COLORS = ["#FFFFFF", "#111111", "#FF8A5B", "#FFE14D", "#FF3B30", "#3B82F6", "#22C55E", "#C77DFF"];
const HIGHLIGHTS = ["#FFF200", "#FF4FA3", "#B8FF3B", "#00E1FF", "#FF8A5B"];
const SIZES = ["0.6em", "0.8em", "1em", "1.2em", "1.4em", "1.7em", "2em"];

export default function CaptionPanel({ project, onPresets }: { project: Project; onPresets: () => void }) {
  const sel = studio.state.selection;
  const cap = sel?.type === "caption" ? project.timeline.captions.find((c) => c.id === sel.id) : undefined;
  if (!cap) {
    return (
      <div className="panel">
        <p className="muted" style={{ margin: 0 }}>편집할 자막을 고르세요. 미리보기에서 자막을 끌어 위치를 옮길 수 있어요.</p>
        <div style={{ display: "grid", gap: 4 }}>
          {project.timeline.captions.length === 0 && <span className="faint">자막이 아직 없어요. 타임라인의 ‘자막 추가’ 또는 AI에게 요청하세요.</span>}
          {project.timeline.captions.map((c) => (
            <button key={c.id} className="btn" style={{ justifyContent: "flex-start", height: "auto", padding: "8px 10px", textAlign: "left" }} onClick={() => { studio.select({ type: "caption", id: c.id }); transport.seek(c.start); }}>
              <span className="num faint" style={{ fontSize: 11 }}>{fmtTime(c.start)}</span>
              <span className="grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{docToPlainText(c.doc).replace(/\n/g, " ")}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  return <CaptionEditor key={cap.id} cap={cap} onPresets={onPresets} />;
}

function CaptionEditor({ cap, onPresets }: { cap: Caption; onPresets: () => void }) {
  const preset = getPreset(cap.presetId);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false, blockquote: false, codeBlock: false, code: false, horizontalRule: false, link: false, strike: false }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["paragraph"], alignments: ["left", "center", "right"] }),
    ],
    content: cap.doc,
    onUpdate: ({ editor }) => {
      // JSON is the source of truth for save/restore; HTML is kept for export/search.
      const doc = editor.getJSON() as Caption["doc"];
      const html = editor.getHTML();
      studio.edit("자막 편집", (p) => { const c = p.timeline.captions.find((x) => x.id === cap.id); if (c) { c.doc = doc; (c as Caption & { html?: string }).html = html; } }, `rte-${cap.id}`);
    },
  });

  // reflect external changes (undo, AI edits) into the editor
  useEffect(() => {
    if (!editor) return;
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(cap.doc)) editor.commands.setContent(cap.doc, { emitUpdate: false });
  }, [cap.doc, editor]);

  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? {
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      color: e.getAttributes("textStyle").color as string | undefined,
      font: e.getAttributes("textStyle").fontFamily as string | undefined,
      size: e.getAttributes("textStyle").fontSize as string | undefined,
      align: (["left", "center", "right"] as const).find((a) => e.isActive({ textAlign: a })),
      empty: e.state.selection.empty,
    } : null,
  });

  const set = (label: string, fn: (c: Caption) => void, key?: string) => studio.edit(label, (p) => { const c = p.timeline.captions.find((x) => x.id === cap.id); if (c) fn(c); }, key);
  const chain = () => editor!.chain().focus();
  const [customColor, setCustomColor] = useState("#FF8A5B");

  const fontOptions = useMemo(() => FONTS.map((f) => <option key={f.family} value={f.family}>{f.label}</option>), []);

  return (
    <div className="panel">
      <div className="row">
        <strong className="grow">자막 편집</strong>
        <button className="btn sm" onClick={onPresets} title="프리셋 바꾸기">{preset.name}</button>
      </div>
      <div className="rte">
        <div className="rte-tools">
          <button className={`btn icon sm ${st?.bold ? "on" : ""}`} aria-label="굵게" onClick={() => chain().toggleBold().run()}><b>B</b></button>
          <button className={`btn icon sm ${st?.italic ? "on" : ""}`} aria-label="기울임" onClick={() => chain().toggleItalic().run()}><i>I</i></button>
          <button className={`btn icon sm ${st?.underline ? "on" : ""}`} aria-label="밑줄" onClick={() => chain().toggleUnderline().run()}><u>U</u></button>
          <span style={{ width: 1, height: 18, background: "var(--line)" }} />
          {(["left", "center", "right"] as const).map((a) => (
            <button key={a} className={`btn sm ${st?.align === a ? "on" : ""}`} onClick={() => chain().setTextAlign(a).run()}>{a === "left" ? "왼쪽" : a === "center" ? "가운데" : "오른쪽"}</button>
          ))}
        </div>
        <div className="rte-tools">
          <span className="label">글자색</span>
          {COLORS.map((c) => <button key={c} className="swatch" style={{ background: c, outline: st?.color?.toUpperCase() === c ? "2px solid var(--orange)" : undefined }} aria-label={`글자색 ${c}`} onClick={() => chain().setColor(c).run()} />)}
          <input type="color" value={customColor} aria-label="직접 고른 글자색" onChange={(e) => { setCustomColor(e.target.value); chain().setColor(e.target.value).run(); }} style={{ width: 24, height: 22, border: 0, padding: 0, background: "none" }} />
          <button className="btn sm ghost" onClick={() => chain().unsetColor().run()}>기본</button>
        </div>
        <div className="rte-tools">
          <span className="label">형광펜</span>
          {HIGHLIGHTS.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-label={`형광펜 ${c}`} onClick={() => chain().setHighlight({ color: c }).run()} />)}
          <button className="btn sm ghost" onClick={() => chain().setHighlight({ color: preset.highlight }).run()}>프리셋색</button>
          <button className="btn sm ghost" onClick={() => chain().unsetHighlight().run()}>지우기</button>
        </div>
        <div className="rte-tools">
          <select className="select grow" style={{ height: 28 }} aria-label="글꼴" value={st?.font?.replace(/"/g, "") ?? ""} onChange={(e) => (e.target.value ? chain().setFontFamily(e.target.value).run() : chain().unsetFontFamily().run())}>
            <option value="">프리셋 글꼴 ({preset.font})</option>
            {fontOptions}
          </select>
          <select className="select" style={{ height: 28, width: 92 }} aria-label="글자 크기" value={st?.size ?? ""} onChange={(e) => (e.target.value ? chain().setFontSize(e.target.value).run() : chain().unsetFontSize().run())}>
            <option value="">크기 기본</option>
            {SIZES.map((s) => <option key={s} value={s}>{Math.round(parseFloat(s) * 100)}%</option>)}
          </select>
        </div>
        <EditorContent editor={editor} />
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>{st?.empty === false ? "선택한 부분에만 서식이 적용돼요." : "단어를 드래그해 선택하면 그 단어만 따로 꾸밀 수 있어요. Shift+Enter로 줄바꿈해요."}</p>

      <div className="row">
        <label className="field grow"><span>시작</span><input className="input num" type="number" step={0.1} min={0} value={cap.start.toFixed(2)} onChange={(e) => set("자막 시간", (c) => { c.start = Math.max(0, Number(e.target.value)); if (c.end <= c.start) c.end = c.start + 0.5; }, `time-${cap.id}`)} /></label>
        <label className="field grow"><span>끝</span><input className="input num" type="number" step={0.1} min={0} value={cap.end.toFixed(2)} onChange={(e) => set("자막 시간", (c) => { c.end = Math.max(c.start + 0.1, Number(e.target.value)); }, `time-${cap.id}`)} /></label>
      </div>
      <label className="field"><span>전체 크기 {Math.round(cap.sizeScale * 100)}%</span><input className="range" type="range" min={0.4} max={2.5} step={0.05} value={cap.sizeScale} onChange={(e) => set("자막 크기", (c) => { c.sizeScale = Number(e.target.value); }, `size-${cap.id}`)} /></label>
      <label className="field"><span>세로 위치</span><input className="range" type="range" min={0.03} max={0.97} step={0.005} value={cap.box.y} onChange={(e) => set("자막 위치", (c) => { c.box.y = Number(e.target.value); }, `pos-${cap.id}`)} /></label>
      <label className="field"><span>가로 위치</span><input className="range" type="range" min={0.05} max={0.95} step={0.005} value={cap.box.x} onChange={(e) => set("자막 위치", (c) => { c.box.x = Number(e.target.value); }, `posx-${cap.id}`)} /></label>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {([["위", 0.16], ["가운데", 0.5], ["아래", 0.8]] as const).map(([l, y]) => <button key={l} className="btn sm" onClick={() => set("자막 위치", (c) => { c.box.y = y; c.box.x = 0.5; })}>{l}</button>)}
        <button className="btn sm" onClick={() => transport.seek(cap.start)}>이 자막으로 이동</button>
      </div>
    </div>
  );
}
