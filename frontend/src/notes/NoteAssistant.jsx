import MindMapView from '../ai/MindMapView'
import { parseTree } from '../ai/visuals'
import Chat from '../ai/Chat'
import Review from '../schedules/Review'
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { canUse } from "../api";

const aiActions = [
  { key: "summarize", icon: "✨", label: "智能摘要", color: "#6C63FF" },
  { key: "classify", icon: "🏷️", label: "智能分类", color: "#10b981" },
  { key: "todos", icon: "📋", label: "提取待办", color: "#f59e0b" },
  { key: "plan", icon: "📅", label: "日程规划", color: "#8b5cf6" },
  { key: "mindmap", icon: "🧠", label: "思维导图", color: "#ec4899" },
];

export default function NoteAssistant({ note, editor, current, edit, flush }) {
  const { content } = note;
  const navigate = useNavigate();
  const [aiLoading, setAiLoading] = useState("");
  const [aiResult, setAiResult] = useState("");
  const [mindmapData, setMindmapData] = useState(null);

  // 通用 AI 功能处理
  async function handleAI(action) {
    setAiLoading(action);
    setAiResult("");
    setMindmapData(null);

    try {
      let res;
      if (action === "summarize") {
        res = await api.post("/ai/summarize", { content });
        if (res.code === 200) {
          if (current()?.content !== content) throw Error("原文已变化，请重新生成");
          setAiResult(res.data.summary);
          if (window.confirm("将以下内容保存为摘要？\n" + res.data.summary)) edit({ summary: res.data.summary });
        } else {
          setAiResult("❌ " + (res.message || "操作失败"));
        }
      } else if (action === "classify") {
        res = await api.post("/ai/classify", { content });
        if (res.code === 200) {
          if (current()?.content !== content) throw Error("原文已变化，请重新生成");
          edit({ category: res.data.category });
          setAiResult(`分类建议：${res.data.category}`);
        } else {
          setAiResult("❌ " + (res.message || "操作失败"));
        }
      } else if (action === "todos") {
        res = await api.post("/ai/extract-todos", { content });
        if (res.code === 200 && res.data.todos.length > 0) {
          setAiResult(`✅ 已提取 ${res.data.todos.length} 个待办（尚未写入）\n${res.data.todos.map(t => t.title + " " + (t.start_time || "")).join("\n")}`);
        } else {
          setAiResult(res.message || "未找到待办事项");
        }
      } else if (action === "plan") {
        res = await api.post("/ai/plan-schedule", { content });
        if (res.code === 200 && res.data.plans?.length > 0) {
          setAiResult(
            `📅 已规划 ${res.data.plans.length} 项日程（尚未写入）\n\n${res.data.plans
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
        if (res.code === 200 && res.data.mindmap) {
          setMindmapData(parseTree(res.data.mindmap));
          setAiResult("✅ 思维导图已生成");
        } else {
          setAiResult(res.data?.raw || res.message || "❌ 生成失败");
        }
      }
    } catch (error) {
      setAiResult("❌ " + error.message);
    }
    setAiLoading("");
  }

  return (
    <details open className="assistant-panel">
      <summary>AI 助手</summary>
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
          <span style={{ fontSize: 16 }}>🤖</span> AI 智能功能 {!canUse('ai') && '（未授权）'}
        </div>
        <Chat content={content} selection={editor} edit={edit}/>
        <Review content={content} note={note} flush={flush}/>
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
              disabled={!!aiLoading || !canUse('ai')}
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
      {aiResult && !aiLoading && !mindmapData && (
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
          {aiResult.includes("尚未写入") && <button className="btn btn-outline" onClick={() => navigate("/schedule")}>手动管理日程</button>}
        </div>
      )}

    </details>
  );
}
