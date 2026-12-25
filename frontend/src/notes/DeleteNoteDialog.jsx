export default function DeleteNoteDialog({ deleting, onCancel, onConfirm }) {
  return (
    <div
      onClick={() => !deleting && onCancel()}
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
            onClick={onCancel}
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
            onClick={onConfirm}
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
  );
}
