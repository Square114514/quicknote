import { useState } from "react";
import api, { getToken } from "../api";

export default function NoteExportMenu({ id, title }) {
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exporting, setExporting] = useState("");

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

  return (
    <>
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
    </>
  );
}
