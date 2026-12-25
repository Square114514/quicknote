import { useEffect, useState } from "react";
import api from "../api";

function formatVersionTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function VersionHistory({ id, content, snapshotSaving, onRestore, onClose, setToast }) {
  const [versions, setVersions] = useState([]);
  const [versionsLoading, setVersionsLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get(`/notes/${id}/versions`, { signal }).then(res => {
      if (signal.aborted) return;
      if (res.code !== 200) throw Error(res.message);
      setVersions(res.data || []);
    }).catch(() => {
      if (!signal.aborted) setToast("❌ 历史版本加载失败");
    }).finally(() => {
      if (!signal.aborted) setVersionsLoading(false);
    });
    return () => controller.abort();
  }, [id, setToast]);

  return (
    <div
      className="note-history-overlay"
      onClick={onClose}
    >
      <div
        className="note-history-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="note-history-header">
          <div>
            <div className="note-history-title">历史版本</div>
            <div className="note-history-subtitle">
              {versions.length ? `${versions.length} 个快照` : "暂无快照"}
            </div>
          </div>
          <button
            className="note-history-close"
            onClick={onClose}
            aria-label="关闭历史版本"
          >
            ×
          </button>
        </div>

        {versionsLoading ? (
          <div className="note-history-empty">加载中...</div>
        ) : versions.length === 0 ? (
          <div className="note-history-empty">
            编辑内容超过阈值、修改标题/分类/标签、离开页面或手动保存后会生成快照。
          </div>
        ) : (
          <div className="note-history-list">
            {versions.map((version) => (
              <div key={version.id} className="note-history-item">
                <div className="note-history-item-main">
                  <span className="note-history-version">
                    V{version.version_number}
                  </span>
                  <span className="note-history-time">
                    {formatVersionTime(version.created_at)}
                  </span>
                </div>
                <div className="note-history-meta">
                  {version.trigger_type === "manual"
                    ? "手动保存"
                    : version.trigger_type === "before_delete"
                      ? "删除前快照"
                      : "自动快照"}
                </div>
                <div className="note-history-preview">
                  {version.title || "无标题"}
                  <details>
                    <summary>预览与对比</summary>
                    <strong>历史正文</strong><pre style={{whiteSpace:"pre-wrap"}}>{version.content}</pre>
                    <strong>当前正文</strong><pre style={{whiteSpace:"pre-wrap"}}>{content}</pre>
                    <button disabled={snapshotSaving} onClick={() => onRestore(version)}>恢复此版本</button>
                  </details>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
