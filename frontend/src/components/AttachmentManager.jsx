import { useState, useEffect, useMemo } from 'react'
import api, { getToken } from '../api'
import { ImageGallery, ImagePreviewModal } from './attachments/ImageGallery'
import AttachmentCard from './attachments/AttachmentCard'
import AttachmentUpload from './attachments/AttachmentUpload'
import { FILE_ICONS, CATEGORY_NAMES } from './attachments/categories'

// 自定义确认弹窗（替代 window.confirm）
function ConfirmDialog({ message, onConfirm, onCancel }) {
    if (!message) return null
    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.5)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', zIndex: 10001
        }} onClick={onCancel}>
            <div onClick={e => e.stopPropagation()} style={{
                background: 'var(--bg-card)', borderRadius: 16, padding: 24,
                maxWidth: 300, width: '90%', boxShadow: '0 20px 60px rgba(0,0,0,0.2)'
            }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary)', marginBottom: 20, lineHeight: 1.6 }}>
                    {message}
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                    <button onClick={onCancel} style={{
                        padding: '8px 20px', borderRadius: 10, border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)', color: 'var(--text-secondary)',
                        cursor: 'pointer', fontFamily: 'inherit', fontSize: 13
                    }}>取消</button>
                    <button onClick={onConfirm} style={{
                        padding: '8px 20px', borderRadius: 10, border: 'none',
                        background: 'var(--danger)', color: '#fff',
                        cursor: 'pointer', fontFamily: 'inherit', fontSize: 13
                    }}>删除</button>
                </div>
            </div>
        </div>
    )
}

export default function AttachmentManager({ noteId }) {
    const [attachments, setAttachments] = useState([])
    const [previewId, setPreviewId] = useState(null)
    const [error, setError] = useState('')
    const [pendingDelete, setPendingDelete] = useState(null)

    // 加载附件列表
    useEffect(() => {
        if (!noteId) return
        const controller = new AbortController()
        api.get(`/attachments/note/${noteId}`, { signal: controller.signal }).then(res => {
            if (controller.signal.aborted) return
            if (res.code !== 200) return setError(res.message)
            setAttachments(res.data || [])
        }).catch(() => {
            if (!controller.signal.aborted) setError('加载附件失败')
        })
        return () => controller.abort()
    }, [noteId])

    // 错误提示3秒后自动消失
    useEffect(() => {
        if (!error) return
        const timer = setTimeout(() => setError(''), 3000)
        return () => clearTimeout(timer)
    }, [error])

    // 图片列表（useMemo缓存）
    const imageAttachments = useMemo(() => attachments.filter(a => a.category === 'image'), [attachments])

    function handleUploaded(files) {
        setAttachments(prev => [...files, ...prev])
    }

    const previewIndex = imageAttachments.findIndex(image => image.id === previewId)

    // 下载文件
    async function handleDownload(attachment) {
        try {
            const token = getToken()
            const baseURL = api.defaults.baseURL
            const res = await fetch(`${baseURL}/attachments/file/${attachment.id}?download=true`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {}
            })
            if (!res.ok) throw new Error('下载失败')
            const blob = await res.blob()
            const url = window.URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = attachment.original_name
            document.body.appendChild(link)
            link.click()
            link.remove()
            window.URL.revokeObjectURL(url)
        } catch (e) {
            setError('下载失败: ' + e.message)
        }
    }

    // 删除附件（使用自定义确认弹窗）
    async function confirmDelete() {
        setPendingDelete(null)
        if (!pendingDelete) return
        try {
            const res = await api.delete(`/attachments/${pendingDelete.id}`)
            if (res.code === 200) {
                setAttachments(prev => prev.filter(a => a.id !== pendingDelete.id))
            } else {
                setError(res.message || '删除失败')
            }
        } catch {
            setError('删除失败')
        }
    }

    // 分类统计
    const categoryStats = useMemo(() =>
        attachments.reduce((acc, a) => {
            acc[a.category] = (acc[a.category] || 0) + 1
            return acc
        }, {}),
        [attachments]
    )

    return (
        <div style={{ marginTop: 16 }}>
            {/* 标题 */}
            <div style={{
                fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)',
                marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6
            }}>
                <span style={{ fontSize: 16 }}>📎</span>
                附件 {attachments.length > 0 && `(${attachments.length})`}
            </div>

            <AttachmentUpload noteId={noteId} onUploaded={handleUploaded} onError={setError} />

            {/* 错误提示（自动消失） */}
            {error && (
                <div style={{
                    background: 'var(--msg-error-bg)', color: 'var(--danger)',
                    padding: '10px 14px', borderRadius: 10, fontSize: 12, marginBottom: 12,
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                }}>
                    <span>❌ {error}</span>
                    <button onClick={() => setError('')}
                        style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 14 }}
                    >×</button>
                </div>
            )}

            {/* 分类统计标签 */}
            {attachments.length > 0 && Object.keys(categoryStats).length > 1 && (
                <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
                    {Object.entries(categoryStats).map(([cat, count]) => (
                        <span key={cat} style={{
                            background: 'var(--bg-secondary)', padding: '3px 8px',
                            borderRadius: 6, fontSize: 11, color: 'var(--text-secondary)'
                        }}>
                            {FILE_ICONS[cat]} {CATEGORY_NAMES[cat]} ({count})
                        </span>
                    ))}
                </div>
            )}

            {/* 附件列表 */}
            {attachments.length > 0 ? (
                <div style={{
                    display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10
                }}>
                    {attachments.map(attachment => (
                        <AttachmentCard key={attachment.id} attachment={attachment}
                            onDelete={setPendingDelete} onPreview={setPreviewId} onDownload={handleDownload}
                        />
                    ))}
                </div>
            ) : (
                <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text-muted)', fontSize: 12 }}>
                    暂无附件，点击上方按钮添加
                </div>
            )}

            {/* 图片预览弹窗 */}
            {previewIndex >= 0 && (imageAttachments.length === 1 ? (
                <ImagePreviewModal src={previewId} onClose={() => setPreviewId(null)} />
            ) : (
                <ImageGallery
                    attachments={imageAttachments}
                    startIndex={previewIndex}
                    onClose={() => setPreviewId(null)}
                />
            ))}

            {pendingDelete && (
                <ConfirmDialog
                    message={`确认删除「${pendingDelete.original_name}」？`}
                    onConfirm={confirmDelete}
                    onCancel={() => setPendingDelete(null)}
                />
            )}

            {/* 悬浮样式 */}
            <style>{`
                .attachment-hover-overlay { opacity: 0 !important; }
                .attachment-hover-overlay:hover { opacity: 1 !important; }
            `}</style>
        </div>
    )
}
