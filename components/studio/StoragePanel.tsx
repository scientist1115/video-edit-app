"use client";
import { useEffect, useState } from "react";
import type { Project } from "@/lib/types";
import { api, fileUrl, fmtBytes, type StorageInfo } from "@/lib/client/api";
import { studio, useStudio } from "@/lib/client/store";

export default function StoragePanel({ project }: { project: Project }) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const saveState = useStudio((s) => s.saveState);
  const lastSavedAt = useStudio((s) => s.lastSavedAt);
  const load = () => void api.storage(project.id).then(setInfo).catch(() => {});
  useEffect(load, [project.id, project.renders.length]);
  return (
    <div className="panel">
      <div className="card flat" style={{ fontSize: 12.5 }}>
        <div className="row"><span className="grow">프로젝트 데이터 (타임라인, 자막 JSON, 대화, 계획)</span><span className="num">{info ? fmtBytes(info.dataSize) : "-"}</span></div>
        <div className="row"><span className="grow">전체 사용량</span><span className="num">{info ? fmtBytes(info.totalSize) : "-"}</span></div>
        <div className="row"><span className="grow">자동 저장</span><span>{saveState === "saved" ? `저장됨${lastSavedAt ? ` ${new Date(lastSavedAt).toLocaleTimeString("ko-KR")}` : ""}` : saveState === "saving" ? "저장 중" : saveState === "dirty" ? "변경 사항 있음" : "서버에 저장 못 함 (기기에 임시 보관 중)"}</span></div>
        <div className="row"><span className="grow">편집 기록</span><span>{project.editLog.length}회</span></div>
      </div>
      <span className="label">원본과 프록시</span>
      {info?.media.map((m) => (
        <div key={m.id} style={{ fontSize: 12.5, display: "grid", gap: 2 }}>
          <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}{m.library ? <span className="faint"> (음악 라이브러리)</span> : null}</div>
          <div className="faint num">원본 {fmtBytes(m.originalSize)}{m.proxySize ? `, 미리보기용 프록시 ${fmtBytes(m.proxySize)}` : ""}</div>
        </div>
      ))}
      <span className="label">렌더링 결과물</span>
      {!info?.renders.length && <span className="faint" style={{ fontSize: 12.5 }}>아직 없어요.</span>}
      {info?.renders.map((r) => (
        <div key={r.id} className="row" style={{ fontSize: 12.5 }}>
          <span className="grow">{new Date(r.createdAt).toLocaleString("ko-KR")}</span>
          <span className="badge">{r.status === "done" ? fmtBytes(r.fileSize) : r.status}</span>
          {r.file && r.status === "done" && <a className="btn sm" href={`${fileUrl(r.file)}?download=${encodeURIComponent(project.name)}.mp4`}>받기</a>}
        </div>
      ))}
      <div className="row">
        <span className="grow faint" style={{ fontSize: 12 }}>렌더 캐시 {info ? fmtBytes(info.cacheSize) : "-"}: 바뀐 클립만 다시 인코딩하는 데 쓰여요.</span>
        <button className="btn sm" onClick={() => void api.clearCache(project.id).then(load).then(() => studio.toast("렌더 캐시를 비웠어요."))}>비우기</button>
      </div>
    </div>
  );
}
