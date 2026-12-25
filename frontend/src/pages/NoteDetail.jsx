import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import api from "../api";
import NoteAssistant from "../notes/NoteAssistant";
import NoteExportMenu from "../notes/NoteExportMenu";
import VersionHistory from "../notes/VersionHistory";
import DeleteNoteDialog from "../notes/DeleteNoteDialog";
import { useNoteAutosave } from "../notes/useNoteAutosave";
import AttachmentManager from "../components/AttachmentManager";
import ShareModal from "../components/ShareModal";

export default function NoteDetail() {
  const { id } = useParams();
  return <Editor key={id} id={id} />;
}

function Editor({ id }) {
  const editor = useRef(null);
  const navigate = useNavigate();
  const { note, status: saveStatus, warning, message, edit, flush, resolve, current } = useNoteAutosave(id);
  const { title, content, summary, category, is_pinned: isPinned } = note || {};
  const [params] = useSearchParams();
  const loaded = !!note;
  useEffect(() => {
    if (!loaded || !params.has("start")) return;
    const start = Number(params.get("start"));
    editor.current.focus();
    editor.current.setSelectionRange(start, start + Number(params.get("length")));
  }, [params, loaded]);
  const [showVersions, setShowVersions] = useState(false);
  const [snapshotSaving, setSnapshotSaving] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState("");

  // Toast 自动消失
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 2500);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  async function saveCurrentVersion() {
    setSnapshotSaving(true);
    try {
      const saved = await flush();
      if (!saved) throw Error("请先解决保存问题");
      const result = await api.post(`/notes/${id}/versions`, { revision: saved.revision, trigger_type: "manual" });
      if (result.code !== 200) throw Error(result.message);
      setToast("当前版本已保存");
      return true;
    } catch (error) {
      setToast(error.message);
      return false;
    } finally {
      setSnapshotSaving(false);
    }
  }

  async function restoreVersion(version) {
    const before = current();
    if (!window.confirm("保存当前快照并恢复这个版本？") || !await saveCurrentVersion()) return;
    if (current().content !== before.content || current().title !== before.title) return setToast("原文已变化");
    const { title, content, summary, category, is_pinned } = version;
    edit({ title, content, summary, category, is_pinned });
    if (await flush()) setShowVersions(false);
  }

  function togglePin() {
    edit({ is_pinned: Number(!isPinned) });
    flush();
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      if (!await flush()) throw Error("保存失败");
      const res = await api.delete(`/notes/${id}`);
      setShowDeleteConfirm(false);
      if (res?.code === 200) {
        setToast(res.message || "已移至回收站");
        // 短暂展示提示后跳转
        setTimeout(() => navigate("/notes"), 600);
      } else {
        setToast("❌ " + (res?.message || "删除失败"));
      }
    } catch {
      setShowDeleteConfirm(false);
      setToast("❌ 网络错误，请重试");
    } finally {
      setDeleting(false);
    }
  }

  if (saveStatus === "failed") return <div role="alert">{message}<button onClick={() => location.reload()}>重试</button><button onClick={() => navigate("/notes")}>返回</button></div>;
  if (!note)
    return (
      <div className="loading">
        <div className="spinner" />
      </div>
    );

  return (
    <div className="note-detail">
      <div className="note-detail-header">

        <button className="back-btn" aria-label="返回笔记列表" onClick={() => navigate("/notes")}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span></span>
        <span style={{ position: "relative" }}>
          <button
            className="btn btn-sm btn-outline"
            onClick={() => setShowShare(true)}
          >
            🔗 分享
          </button>
          <NoteExportMenu id={id} title={title} />
        </span>
        <button
          className="btn btn-sm btn-outline"
          onClick={saveCurrentVersion}
          disabled={snapshotSaving}
        >
          {snapshotSaving ? "保存版本中..." : "保存当前版本"}
        </button>
        <button
          className="btn btn-sm btn-outline note-history-btn"
          onClick={() => setShowVersions(true)}
        >
          历史版本
        </button>
        <button
          type="button"
          className={`note-pin-header-btn ${isPinned ? "is-pinned" : ""}`}
          onClick={togglePin}
          title={isPinned ? "取消置顶" : "置顶"}
          aria-label={isPinned ? "取消置顶" : "置顶"}
        >
          {isPinned ? "📌" : "📍"}
        </button>
        <button
          className="btn btn-sm"
          style={{
            background: "var(--logout-bg)",
            color: "var(--danger)",
            border: "none",
            padding: "8px 10px",
          }}
          aria-label="删除笔记"
          onClick={() => setShowDeleteConfirm(true)}
        >
          🗑️
        </button>
      </div>

      <input
        className="note-title-input"
        value={title}
        onChange={(e) => edit({ title: e.target.value })}
        placeholder="笔记标题"
      />

      <div
        style={{
          display: "flex",
          gap: 8,
          marginBottom: 12,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >

        <span className="tag-badge">{category}</span>
        <span
          className={`note-save-status ${saveStatus === "saving" ? "is-saving" : saveStatus === "saved" ? "is-saved" : saveStatus === "error" ? "is-error" : ""}`}
        >
          {saveStatus === "saving"
            ? "保存中"
            : saveStatus === "saved"
              ? "已保存"
              : saveStatus === "unsaved"
                ? "待保存"
                : saveStatus === "conflict" ? "其他页面已修改" : navigator.onLine ? "保存失败" : "离线待同步"}
        </span>
        {warning && <small role="status">{warning}</small>}
        {saveStatus === "error" && <button onClick={flush}>重试保存</button>}
        {saveStatus === "conflict" && <>
          <button onClick={() => resolve(true)}>保留本地并覆盖云端</button>
          <button onClick={() => resolve(false)}>放弃本地，使用云端</button>
        </>}
        {isPinned ? (
          <span
            className="tag-badge"
            style={{ background: "rgba(245,158,11,0.15)", color: "#f59e0b" }}
          >
            📌 置顶
          </span>
        ) : null}
        {note.is_voice ? (
          <span className="tag-badge tag-badge-voice">🎤 语音记录</span>
        ) : null}
      </div>

      <textarea
        className="note-content-area"
        ref={editor}
        value={content}
        onChange={(e) => edit({ content: e.target.value })}
        placeholder="写下你的想法..."
      />

      <NoteAssistant note={note} editor={editor} current={current} edit={edit} flush={flush} />

      {/* 摘要展示 */}
      {summary && (
        <div className="summary-box">
          <div className="summary-box-title">AI 摘要</div>
          {summary}
        </div>
      )}

      <AttachmentManager noteId={id} />

      {showVersions && (
        <VersionHistory
          id={id}
          content={content}
          snapshotSaving={snapshotSaving}
          onRestore={restoreVersion}
          onClose={() => setShowVersions(false)}
          setToast={setToast}
        />
      )}
      {showDeleteConfirm && (
        <DeleteNoteDialog
          deleting={deleting}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={confirmDelete}
        />
      )}
      {showShare && (
        <ShareModal
          type="note"
          resourceId={id}
          title={title || note?.title}
          onClose={() => setShowShare(false)}
        />
      )}
      {/* Toast 提示 */}
      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: 80,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(0,0,0,0.85)",
            color: "#fff",
            padding: "10px 20px",
            borderRadius: 20,
            fontSize: 13,
            zIndex: 10002,
            boxShadow: "0 4px 16px rgba(0,0,0,0.2)",
            maxWidth: "85vw",
            textAlign: "center",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
