import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api, { getToken } from "../api";
import AttachmentManager from "../components/AttachmentManager";
import ShareModal from "../components/ShareModal";


// 思维导图渲染组件
function MindMapView({ data, level = 0 }) {
  if (!data) return null;
  const colors = ["#6C63FF", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6"];
  const color = colors[level % colors.length];
  return (
    <div style={{ paddingLeft: level > 0 ? 14 : 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "5px 0",
        }}
      >
        {level > 0 && (
          <div
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: color,
              flexShrink: 0,
            }}
          />
        )}
        <span
          style={{
            fontSize: level === 0 ? 15 : level === 1 ? 13 : 12,
            fontWeight: level <= 1 ? 600 : 400,
            color:
              level === 0
                ? "var(--text-primary)"
                : level === 1
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
          }}
        >
          {data.title}
        </span>
      </div>
      {level === 0 && (
        <div
          style={{
            height: 1,
            background: `linear-gradient(90deg, ${color}, transparent)`,
            margin: "3px 0 6px",
          }}
        />
      )}
      {data.children &&
        data.children.map((child, i) => (
          <MindMapView key={i} data={child} level={level + 1} />
        ))}
    </div>
  );
}

// 会员升级弹窗
function UpgradeModal({ show, onClose, navigate }) {
  if (!show) return null;
  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: "var(--modal-overlay)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg-card)",
          borderRadius: 20,
          width: "100%",
          maxWidth: 340,
          overflow: "hidden",
          boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
          animation: "modalIn 0.3s ease",
        }}
      >
        <div
          style={{
            background: "linear-gradient(135deg, #6C63FF, #00D2FF)",
            padding: "28px 24px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 42 }}>🔒</div>
          <div
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: "#fff",
              marginTop: 8,
            }}
          >
            免费次数已用完
          </div>
          <div
            style={{
              fontSize: 13,
              color: "rgba(255,255,255,0.85)",
              marginTop: 6,
            }}
          >
            开通高级会员，享受无限次 AI 功能
          </div>
        </div>
        <div style={{ padding: "20px" }}>
          <button
            onClick={() => {
              onClose();
              navigate("/profile");
            }}
            style={{
              width: "100%",
              padding: "13px 0",
              borderRadius: 14,
              border: "none",
              background: "linear-gradient(135deg, #f59e0b, #eab308)",
              color: "#fff",
              fontSize: 15,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
              boxShadow: "0 6px 20px rgba(245,158,11,0.35)",
            }}
          >
            👑 去开通会员
          </button>
          <button
            onClick={onClose}
            style={{
              width: "100%",
              padding: "10px 0",
              marginTop: 8,
              border: "none",
              background: "transparent",
              color: "var(--text-muted)",
              fontSize: 13,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            稍后再说
          </button>
        </div>
      </div>
    </div>
  );
}

export default function NoteDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [note, setNote] = useState(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [summary, setSummary] = useState("");
  const [category, setCategory] = useState("");
  const [saveStatus, setSaveStatus] = useState("saved"); // saved | saving | unsaved | error
  const [isPinned, setIsPinned] = useState(false);
  const [versions, setVersions] = useState([]);
  const [showVersions, setShowVersions] = useState(false);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [snapshotSaving, setSnapshotSaving] = useState(false);
  const skipAutoSaveRef = useRef(true);
  const autoSaveTimerRef = useRef(null);
  const snapshotTimerRef = useRef(null);
  const baselineRef = useRef("");
  const dirtySinceSnapshotRef = useRef(false);
  const latestFieldsRef = useRef({
    title: "",
    content: "",
    summary: "",
    category: "未分类",
    isPinned: false,
  });

  function snapshotFields(t, c, cat) {
    return JSON.stringify({
      title: t ?? "",
      content: c ?? "",
      category: cat ?? "未分类",
    });
  }
  const [aiLoading, setAiLoading] = useState("");
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState("");
  const [exporting, setExporting] = useState("");

  useEffect(() => {
    latestFieldsRef.current = {
      title,
      content,
      summary,
      category,
      isPinned,
    };
  }, [title, content, summary, category, isPinned]);

  // 扩展 AI 结果
  const [aiResult, setAiResult] = useState("");
  const [mindmapData, setMindmapData] = useState(null);
  const [graphData, setGraphData] = useState(null);

  // Toast 自动消失
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 2500);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const persistNote = useCallback(
    async () => {
      setSaveStatus("saving");
      try {
        const res = await api.put(`/notes/${id}`, {
          title,
          content,
          summary,
          category,
          is_pinned: isPinned,
        });
        if (res.code === 200) {
          setSaveStatus("saved");
          baselineRef.current = snapshotFields(title, content, category);
          if (res.data) setNote(res.data);
          return res.data;
        } else {
          setSaveStatus("error");
        }
      } catch {
        setSaveStatus("error");
      }
      return null;
    },
    [id, title, content, summary, category, isPinned],
  );

  const loadVersions = useCallback(async () => {
    setVersionsLoading(true);
    try {
      const res = await api.get(`/notes/${id}/versions`);
      if (res.code === 200) setVersions(res.data || []);
    } catch {
      setToast("❌ 历史版本加载失败");
    } finally {
      setVersionsLoading(false);
    }
  }, [id]);

  const triggerSnapshot = useCallback(
    async (triggerType = "manual", options = {}) => {
      if (snapshotSaving && triggerType === "manual") return;
      if (options.ensureSaved) {
        const current = snapshotFields(title, content, category);
        if (current !== baselineRef.current) {
          await persistNote();
        }
      }
      if (triggerType === "manual") setSnapshotSaving(true);
      try {
        const res = await api.post(`/notes/${id}/versions`, {
          trigger_type: triggerType,
        });
        if (res.code === 200) {
          if (triggerType === "manual") setToast("✅ 当前版本已保存");
          dirtySinceSnapshotRef.current = false;
          if (showVersions || triggerType === "manual") await loadVersions();
        } else if (triggerType === "manual") {
          setToast("❌ " + (res.message || "保存版本失败"));
        }
      } catch {
        if (triggerType === "manual") setToast("❌ 保存版本失败");
      } finally {
        if (triggerType === "manual") setSnapshotSaving(false);
      }
    },
    [
      id,
      title,
      content,
      category,
      persistNote,
      showVersions,
      loadVersions,
      snapshotSaving,
    ],
  );

  const loadNote = useCallback(async () => {
    skipAutoSaveRef.current = true;
    dirtySinceSnapshotRef.current = false;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    try {
      const res = await api.get(`/notes/${id}`);
      if (res.code === 200) {
        setNote(res.data);
        setTitle(res.data.title);
        setContent(res.data.content);
        setSummary(res.data.summary || "");
        setCategory(res.data.category || "未分类");
        setIsPinned(!!res.data.is_pinned);
        setSaveStatus("saved");
        baselineRef.current = snapshotFields(
          res.data.title,
          res.data.content,
          res.data.category || "未分类",
        );
      }
    } catch (err) {
      console.error("加载笔记失败:", err);
    }
    skipAutoSaveRef.current = false;
  }, [id]);

  useEffect(() => {
    loadNote();
  }, [loadNote]);

  useEffect(() => {
    if (skipAutoSaveRef.current || !note) return;
    const current = snapshotFields(title, content, category);
    if (current === baselineRef.current) return;
    setSaveStatus("unsaved");
    dirtySinceSnapshotRef.current = true;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      persistNote();
    }, 800);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [title, content, category, note, persistNote]);

  useEffect(() => {
    if (!note) return;

    const flushAndSnapshot = async (triggerType) => {
      const current = snapshotFields(title, content, category);
      if (current !== baselineRef.current) {
        await persistNote();
      }
      await triggerSnapshot(triggerType);
    };

    const handleWindowBlur = () => {
      flushAndSnapshot("blur");
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushAndSnapshot("blur");
      }
    };

    const handleBeforeUnload = () => {
      const current = latestFieldsRef.current;
      const payload = JSON.stringify({
        title: current.title,
        content: current.content,
        summary: current.summary,
        category: current.category,
        is_pinned: current.isPinned,
      });
      const token = getToken();
      fetch(`${api.defaults.baseURL}/notes/${id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: token ? `Bearer ${token}` : "",
        },
        body: payload,
        keepalive: true,
      }).then(() => {
        fetch(`${api.defaults.baseURL}/notes/${id}/versions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: token ? `Bearer ${token}` : "",
          },
          body: JSON.stringify({ trigger_type: "unload" }),
          keepalive: true,
        }).catch(() => {});
      }).catch(() => {});
    };

    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    snapshotTimerRef.current = setInterval(() => {
      if (dirtySinceSnapshotRef.current) {
        flushAndSnapshot("interval");
      }
    }, 5 * 60 * 1000);

    return () => {
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (snapshotTimerRef.current) {
        clearInterval(snapshotTimerRef.current);
        snapshotTimerRef.current = null;
      }
    };
  }, [id, note, title, content, category, persistNote, triggerSnapshot]);

  async function saveCurrentVersion() {
    await triggerSnapshot("manual", { ensureSaved: true });
  }

  async function openVersions() {
    setShowVersions(true);
    await loadVersions();
  }

  function formatVersionTime(value) {
    if (!value) return "";
    return new Date(value).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  async function togglePin() {
    const next = !isPinned;
    setIsPinned(next);
    try {
      const res = await api.put(`/notes/${id}`, { is_pinned: next });
      if (res.code === 200) {
        setNote(res.data);
        setToast(next ? "📌 已置顶" : "已取消置顶");
      } else {
        setIsPinned(!next);
        setToast("❌ 操作失败");
      }
    } catch {
      setIsPinned(!next);
      setToast("❌ 网络错误");
    }
  }

  async function deleteNote() {
    // 打开自定义确认弹窗（不用 confirm，避免 Capacitor/部分浏览器阻止）
    setShowDeleteConfirm(true);
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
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

  async function exportNote(format, imageFormat = "png") {
    setShowExportMenu(false);
    setExporting(format === "image" ? `image-${imageFormat}` : format);
    try {
      const token = getToken();
      const res = await fetch(
        `${api.defaults.baseURL}/notes/${id}/export?format=${format}${format === "image" ? `&imageFormat=${imageFormat}` : ""}`,
        {
          method: "GET",
          headers: {
            Authorization: token ? `Bearer ${token}` : "",
          },
        },
      );
      if (!res.ok) throw new Error("导出失败");

      const blob = await res.blob();
      const contentDisposition = res.headers.get("content-disposition") || "";
      const fallbackExt =
        format === "word"
          ? "docx"
          : format === "excel"
            ? "xlsx"
            : format === "image"
              ? imageFormat
              : "pdf";
      const filename = decodeURIComponent(
        contentDisposition.match(/filename="(.+)"/)?.[1] ||
          `${title || "note"}.${fallbackExt}`,
      );

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      const isNative = window?.Capacitor?.isNativePlatform?.();
      alert(
        isNative
          ? "导出成功，已保存到设备下载/文件目录。"
          : "导出成功，文件已开始下载。",
      );
    } catch {
      alert("导出失败，请稍后重试。");
    }
    setExporting("");
  }

  // 通用 AI 功能处理
  async function handleAI(action) {
    setAiLoading(action);
    setAiResult("");
    setMindmapData(null);
    setGraphData(null);

    try {
      let res;
      if (action === "summarize") {
        res = await api.post("/ai/summarize", { content });
        if (res.code === 403 && res.data?.needUpgrade) {
          setShowUpgrade(true);
          setAiLoading("");
          return;
        }
        if (res.code === 200) {
          setSummary(res.data.summary);
          await api.put(`/notes/${id}`, {
            summary: res.data.summary,
            is_pinned: isPinned,
          });
          setSaveStatus("saved");
          setAiResult("✅ 摘要已生成并保存");
        } else {
          setAiResult("❌ " + (res.message || "操作失败"));
        }
      } else if (action === "classify") {
        res = await api.post("/ai/classify", { content });
        if (res.code === 403 && res.data?.needUpgrade) {
          setShowUpgrade(true);
          setAiLoading("");
          return;
        }
        if (res.code === 200) {
          setCategory(res.data.category);
          await api.put(`/notes/${id}`, {
            category: res.data.category,
            is_pinned: isPinned,
          });
          setSaveStatus("saved");
          setAiResult(`📂 已分类为：${res.data.category}`);
        } else {
          setAiResult("❌ " + (res.message || "操作失败"));
        }
      } else if (action === "todos") {
        res = await api.post("/ai/extract-todos", { content });
        if (res.code === 403 && res.data?.needUpgrade) {
          setShowUpgrade(true);
          setAiLoading("");
          return;
        }
        if (res.code === 200 && res.data.todos.length > 0) {
          for (const todo of res.data.todos) {
            await api.post("/schedules", {
              title: todo.title,
              start_time: todo.start_time,
              source: "ai_extract",
            });
          }
          setAiResult(`✅ 已提取 ${res.data.todos.length} 个待办到日程`);
        } else {
          setAiResult(res.message || "未找到待办事项");
        }
      } else if (action === "plan") {
        res = await api.post("/ai/plan-schedule", { content });
        if (res.code === 403 && res.data?.needUpgrade) {
          setShowUpgrade(true);
          setAiLoading("");
          return;
        }
        if (res.code === 200 && res.data.plans?.length > 0) {
          for (const p of res.data.plans) {
            await api.post("/schedules", {
              title: p.title,
              start_time: p.start_time,
              source: "ai_extract",
            });
          }
          setAiResult(
            `📅 已规划 ${res.data.plans.length} 项日程并同步\n\n${res.data.plans
              .map(
                (p) =>
                  `${p.priority === "高" ? "🔴" : p.priority === "中" ? "🟡" : "🟢"} ${p.title} · ${p.duration || ""}`,
              )
              .join("\n")}`,
          );
        } else {
          setAiResult(res.data?.raw || res.message || "未能生成日程规划");
        }
      } else if (action === "mindmap") {
        res = await api.post("/ai/mindmap", { content });
        if (res.code === 403 && res.data?.needUpgrade) {
          setShowUpgrade(true);
          setAiLoading("");
          return;
        }
        if (res.code === 200 && res.data.mindmap) {
          setMindmapData(res.data.mindmap);
          setAiResult("✅ 思维导图已生成");
        } else {
          setAiResult(res.data?.raw || res.message || "❌ 生成失败");
        }
      }
    } catch {
      setAiResult("❌ AI 调用失败");
    }
    setAiLoading("");
  }

  if (!note)
    return (
      <div className="loading">
        <div className="spinner" />
      </div>
    );

  const aiActions = [
    { key: "summarize", icon: "✨", label: "智能摘要", color: "#6C63FF" },
    { key: "classify", icon: "🏷️", label: "智能分类", color: "#10b981" },
    { key: "todos", icon: "📋", label: "提取待办", color: "#f59e0b" },
    { key: "plan", icon: "📅", label: "日程规划", color: "#8b5cf6" },
    { key: "mindmap", icon: "🧠", label: "思维导图", color: "#ec4899" },
  ];

  return (
    <div className="note-detail">
      <div className="note-detail-header">

        <button className="back-btn" onClick={() => navigate("/notes")}>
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
        <span>
           <div style={{ position: "relative", marginRight: "auto" }}>

          <button
            className="btn btn-sm btn-outline"
            onClick={() => setShowShare(true)}
          >
            🔗 分享
          </button>
          <button
            className="btn btn-sm btn-outline"
            onClick={() => setShowExportMenu((v) => !v)}
            disabled={!!exporting}
          >
            {exporting ? "导出中..." : "⬇️ 导出"}
          </button>

          {showExportMenu && (
            <div
              style={{
                position: "absolute",
                right: 0,
                top: 38,
                background: "var(--bg-card)",
                border: "1px solid var(--border-color)",
                borderRadius: 12,
                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
                minWidth: 180,
                zIndex: 30,
                padding: 6,
              }}
            >
              <button
                className="btn btn-sm btn-outline"
                style={{ width: "100%", marginBottom: 6 }}
                onClick={() => exportNote("pdf")}
              >
                导出成 PDF
              </button>
              <button
                className="btn btn-sm btn-outline"
                style={{ width: "100%", marginBottom: 6 }}
                onClick={() => exportNote("word")}
              >
                导出成 Word
              </button>
              <button
                className="btn btn-sm btn-outline"
                style={{ width: "100%", marginBottom: 6 }}
                onClick={() => exportNote("excel")}
              >
                导出成 Excel
              </button>
              <button
                className="btn btn-sm btn-outline"
                style={{ width: "100%", marginBottom: 6 }}
                onClick={() => exportNote("image", "png")}
              >
                导出成 图片 PNG
              </button>
              <button
                className="btn btn-sm btn-outline"
                style={{ width: "100%" }}
                onClick={() => exportNote("image", "jpg")}
              >
                导出成 图片 JPG
              </button>
            </div>
          )}
        </div>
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
          onClick={openVersions}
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
          onClick={deleteNote}
        >
          🗑️
        </button>


      </div>

      <input
        className="note-title-input"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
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
                : "保存失败"}
        </span>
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
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="写下你的想法..."
      />

      {/* 六个 AI 功能 - 圆润卡片网格 */}
      <div style={{ marginTop: 16, marginBottom: 12 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text-secondary)",
            marginBottom: 10,
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span style={{ fontSize: 16 }}>🤖</span> AI 智能功能
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: 8,
          }}
        >
          {aiActions.map((a) => (
            <button
              key={a.key}
              onClick={() => !aiLoading && handleAI(a.key)}
              disabled={!!aiLoading}
              style={{
                background:
                  aiLoading === a.key
                    ? `linear-gradient(135deg, ${a.color}15, ${a.color}08)`
                    : "var(--bg-card)",
                border: `1.5px solid ${aiLoading === a.key ? a.color : "var(--border-color)"}`,
                borderRadius: 14,
                padding: "10px 6px",
                cursor: aiLoading ? "wait" : "pointer",
                textAlign: "center",
                transition: "all 0.25s ease",
                fontFamily: "inherit",
                opacity: aiLoading && aiLoading !== a.key ? 0.45 : 1,
                boxShadow:
                  aiLoading === a.key
                    ? `0 3px 12px ${a.color}20`
                    : "0 1px 4px rgba(0,0,0,0.04)",
                transform: aiLoading === a.key ? "scale(0.97)" : "scale(1)",
              }}
            >
              <div style={{ fontSize: 20, marginBottom: 3 }}>
                {aiLoading === a.key ? "⏳" : a.icon}
              </div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: "var(--text-primary)",
                }}
              >
                {a.label}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* AI 处理中动画 */}
      {aiLoading && (
        <div
          style={{
            textAlign: "center",
            padding: 18,
            background: "var(--summary-gradient)",
            borderRadius: 14,
            border: "1px solid var(--summary-border-color)",
            marginBottom: 12,
          }}
        >
          <div
            className="spinner"
            style={{ margin: "0 auto 10px", width: 22, height: 22 }}
          />
          <div
            style={{ color: "var(--primary)", fontSize: 13, fontWeight: 500 }}
          >
            AI 分析中...
          </div>
        </div>
      )}

      {/* 思维导图结果 */}
      {mindmapData && !aiLoading && (
        <div
          style={{
            background: "var(--bg-card)",
            borderRadius: 16,
            padding: 16,
            border: "1px solid var(--border-color)",
            marginBottom: 12,
            textAlign: "left",
            boxShadow: "0 2px 8px rgba(108,99,255,0.08)",
          }}
        >
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: "var(--text-primary)",
              marginBottom: 10,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            🧠 思维导图
          </div>
          <MindMapView data={mindmapData} />
        </div>
      )}

      {/* AI 文字结果 */}
      {aiResult && !aiLoading && !mindmapData && !graphData && (
        <div
          style={{
            background: aiResult.startsWith("❌")
              ? "var(--msg-error-bg)"
              : "var(--stat-schedule-bg)",
            borderRadius: 14,
            padding: 14,
            border: `1px solid ${aiResult.startsWith("❌") ? "rgba(248,113,113,0.45)" : "var(--auto-schedule-border)"}`,
            marginBottom: 12,
            fontSize: 13,
            lineHeight: 1.6,
            color: aiResult.startsWith("❌")
              ? "var(--danger)"
              : "var(--success)",
            whiteSpace: "pre-wrap",
          }}
        >
          {aiResult}
        </div>
      )}

      {/* 摘要展示 */}
      {summary && (
        <div className="summary-box">
          <div className="summary-box-title">AI 摘要</div>
          {summary}
        </div>
      )}

      {/* 附件管理 - 文件/图片插入功能 */}
      <AttachmentManager
        noteId={id}
        onAttachmentsChange={(attachments) => {
          // 可选：附件变化时的回调处理
          console.log("附件更新:", attachments.length);
        }}
      />

      {/* 会员升级弹窗 */}
      <UpgradeModal
        show={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        navigate={navigate}
      />

      {showVersions && (
        <div
          className="note-history-overlay"
          onClick={() => setShowVersions(false)}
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
                onClick={() => setShowVersions(false)}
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
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 删除确认弹窗 */}
      {showDeleteConfirm && (
        <div
          onClick={() => !deleting && setShowDeleteConfirm(false)}
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.5)",
            backdropFilter: "blur(4px)",
            WebkitBackdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10001,
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "var(--bg-card)",
              borderRadius: 16,
              padding: 24,
              maxWidth: 320,
              width: "100%",
              boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
            }}
          >
            <div
              style={{ fontSize: 36, textAlign: "center", marginBottom: 12 }}
            >
              🗑️
            </div>
            <div
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: "var(--text-primary)",
                textAlign: "center",
                marginBottom: 8,
              }}
            >
              确定删除这条笔记？
            </div>
            <div
              style={{
                fontSize: 12,
                color: "var(--text-muted)",
                textAlign: "center",
                marginBottom: 20,
                lineHeight: 1.5,
              }}
            >
              将移至回收站，30 天内可在「我的 → 回收站」恢复
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                disabled={deleting}
                onClick={() => setShowDeleteConfirm(false)}
                style={{
                  flex: 1,
                  padding: "11px 0",
                  borderRadius: 10,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-secondary)",
                  color: "var(--text-secondary)",
                  cursor: deleting ? "not-allowed" : "pointer",
                  fontFamily: "inherit",
                  fontSize: 14,
                  opacity: deleting ? 0.5 : 1,
                }}
              >
                取消
              </button>
              <button
                disabled={deleting}
                onClick={confirmDelete}
                style={{
                  flex: 1,
                  padding: "11px 0",
                  borderRadius: 10,
                  border: "none",
                  background: "var(--danger)",
                  color: "#fff",
                  cursor: deleting ? "wait" : "pointer",
                  fontFamily: "inherit",
                  fontSize: 14,
                  fontWeight: 600,
                  opacity: deleting ? 0.7 : 1,
                }}
              >
                {deleting ? "删除中..." : "确认删除"}
              </button>
            </div>
          </div>
        </div>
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
