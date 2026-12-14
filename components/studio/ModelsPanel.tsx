"use client";
import { useEffect, useState } from "react";
import { api, type ModelsInfo } from "@/lib/client/api";
import { studio } from "@/lib/client/store";

export default function ModelsPanel() {
  const [info, setInfo] = useState<ModelsInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const load = (refresh = false) => { setLoading(true); void api.models(refresh).then(setInfo).catch((e) => studio.toast(e.message, "error")).finally(() => setLoading(false)); };
  useEffect(() => { void api.models().then(setInfo).catch((e) => studio.toast(e.message, "error")); }, []);
  if (!info) return <div className="panel faint">모델 정보를 불러오는 중…</div>;
  const pin = (role: string, id: string) => {
    const roles = { ...info.settings.roles, [role]: id ? [id] : [] };
    void api.saveModelSettings({ roles }).then(() => load());
  };
  return (
    <div className="panel">
      {!info.hasKey && <div className="card flat" style={{ fontSize: 12.5 }}><strong>OpenRouter 키가 없어요</strong><span>서버의 <code>.env.local</code>에 <code>OPENROUTER_API_KEY</code>를 넣고 서버를 다시 시작하면 AI 분석, 질문, 계획, 수정 요청이 켜져요. 키는 서버에만 있고 브라우저로 보내지지 않아요. 그 전까지는 규칙 기반으로 동작해요.</span></div>}
      {info.lastError && <div className="card flat" style={{ fontSize: 12.5 }}><strong>최근 AI 오류: {info.lastError.reason}</strong><span>{info.lastError.hint}</span><span className="faint" style={{ fontSize: 11, wordBreak: "break-all" }}>{info.lastError.raw}</span></div>}
      {info.error && <div className="badge warn" style={{ height: "auto", padding: 8, whiteSpace: "normal" }}>{info.error}</div>}
      <div className="row">
        <span className="grow faint" style={{ fontSize: 12 }}>무료 모델 {info.models.filter((m) => m.free).length}개{info.fetchedAt ? `, ${new Date(info.fetchedAt).toLocaleTimeString("ko-KR")} 기준` : ""}</span>
        <button className="btn sm" disabled={loading} onClick={() => load(true)}>목록 새로고침</button>
      </div>
      <label className="row" style={{ fontSize: 12.5 }}><input type="checkbox" checked={info.settings.allowPaid} onChange={(e) => void api.saveModelSettings({ allowPaid: e.target.checked }).then(() => load())} /> 유료 모델도 후보에 포함</label>
      {info.roles.map((r) => {
        const need = r.role === "vision" ? "image" : r.role === "transcribe" ? "audio" : "text";
        const opts = info.models.filter((m) => m.input.includes(need));
        return (
          <div key={r.role} style={{ display: "grid", gap: 4 }}>
            <div className="row"><span className="label grow">{r.label}</span><span className="faint" style={{ fontSize: 11 }}>{need === "text" ? "텍스트" : need === "image" ? "이미지 입력 필요" : "오디오 입력 필요"}</span></div>
            <select className="select" value={r.pinned[0] ?? ""} onChange={(e) => pin(r.role, e.target.value)}>
              <option value="">자동 선택{r.candidates[0] ? ` (지금: ${r.candidates[0]})` : " (사용 가능한 모델 없음)"}</option>
              {opts.map((m) => <option key={m.id} value={m.id}>{m.id} ({Math.round(m.context / 1000)}k)</option>)}
            </select>
            {r.candidates.length > 1 && <span className="faint" style={{ fontSize: 11 }}>실패 시 대체: {r.candidates.slice(1, 4).join(", ")}</span>}
          </div>
        );
      })}
    </div>
  );
}
