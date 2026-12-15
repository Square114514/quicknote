/**
 * 附件管理组件 - 文件/图片插入笔记
 * 支持：拍照、图片上传、PDF/Word/Excel等文件上传、预览、下载
 * 
 * 优化：集成 FilePreview 画廊、音视频播放、错误提示自动消失、
 *       ESC/方向键操作、上传取消、query token 音视频认证
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import api, { getToken } from '../api'
import { ImageGallery } from './FilePreview'

// 文件图标映射
const FILE_ICONS = {
    image: '🖼️', pdf: '📄', word: '📝', excel: '📊',
    ppt: '📽️', text: '📃', audio: '🎵', video: '🎬', other: '📎'
}

// 文件类型显示名
const CATEGORY_NAMES = {
    image: '图片', pdf: 'PDF', word: 'Word', excel: 'Excel',
    ppt: 'PPT', text: '文本', audio: '音频', video: '视频', other: '其他'
}

// 格式化文件大小（提取为公共函数）
export function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(1024))
    return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + ' ' + units[i]
}

// 获取带认证的文件URL
function getAuthenticatedFileURL(attachmentId) {
    const token = getToken()
    const baseURL = api.defaults.baseURL.replace('/api', '')
    return `${baseURL}/api/attachments/file/${attachmentId}${token ? `?token=${token}` : ''}`
}

// 图片预览弹窗
function ImagePreviewModal({ src, onClose }) {
    useEffect(() => {
        function handleKey(e) {
            if (e.key === 'Escape') onClose()
        }
        window.addEventListener('keydown', handleKey)
        return () => window.removeEventListener('keydown', handleKey)
    }, [onClose])

    if (!src) return null
    return (
        <div
            onClick={onClose}
            style={{
                position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                background: 'rgba(0,0,0,0.9)', display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                zIndex: 10000, padding: 20
            }}
        >
            <img src={src} alt="预览"
                style={{
                    maxWidth: '95%', maxHeight: '95%', borderRadius: 8,
                    boxShadow: '0 10px 40px rgba(0,0,0,0.5)'
                }}
                onClick={e => e.stopPropagation()}
            />
            <button onClick={onClose}
                style={{
                    position: 'absolute', top: 20, right: 20,
                    background: 'rgba(255,255,255,0.2)', border: 'none',
                    color: '#fff', fontSize: 24, width: 44, height: 44,
                    borderRadius: '50%', cursor: 'pointer'
                }}
            >×</button>
        </div>
    )
}

// 附件卡片组件
function AttachmentCard({ attachment, onDelete, onPreview, onDownload }) {
    const isImage = attachment.category === 'image'
    const isAudio = attachment.category === 'audio'
    const isVideo = attachment.category === 'video'
    const baseURL = api.defaults.baseURL.replace('/api', '')
    const token = getToken()

    return (
        <div style={{
            background: 'var(--bg-card)', borderRadius: 12,
            border: '1px solid var(--border-color)', overflow: 'hidden',
            transition: 'all 0.2s ease', boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
        }}>
            {/* 预览区域 */}
            <div
                onClick={() => isImage ? onPreview(attachment) : onDownload(attachment)}
                style={{
                    height: isAudio ? 'auto' : isVideo ? 'auto' : 100,
                    background: isImage ? '#f3f4f6' : 'linear-gradient(135deg, #f8fafc, #f1f5f9)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer', position: 'relative', overflow: 'hidden'
                }}
            >
                {isImage && attachment.thumbnail_path ? (
                    <img src={`${baseURL}/api/attachments/thumbnail/${attachment.id}`}
                        alt={attachment.original_name}
                        style={{ width: '100%', height: 100, objectFit: 'cover' }}
                    />
                ) : isAudio ? (
                    <div style={{ padding: '8px 10px', width: '100%' }}>
                        <audio controls style={{ width: '100%', height: 36 }}
                            src={getAuthenticatedFileURL(attachment.id)}
                            onClick={e => e.stopPropagation()}
                        />
                    </div>
                ) : isVideo ? (
                    <video controls style={{ width: '100%', maxHeight: 150 }}
                        src={getAuthenticatedFileURL(attachment.id)}
                        onClick={e => e.stopPropagation()}
                    />
                ) : (
                    <span style={{ fontSize: 36 }}>{FILE_ICONS[attachment.category] || '📎'}</span>
                )}
                {/* 悬浮操作（仅非音视频） */}
                {!isAudio && !isVideo && (
                    <div style={{
                        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.4)', display: 'flex',
                        alignItems: 'center', justifyContent: 'center',
                        opacity: 0, transition: 'opacity 0.2s'
                    }} className="attachment-hover-overlay">
                        <span style={{ color: '#fff', fontSize: 12 }}>
                            {isImage ? '点击预览' : '点击下载'}
                        </span>
                    </div>
                )}
            </div>

            {/* 信息区域 */}
            <div style={{ padding: '8px 10px' }}>
                <div style={{
                    fontSize: 12, fontWeight: 500, color: 'var(--text-primary)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: 4
                }} title={attachment.original_name}>
                    {attachment.original_name}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        {attachment.sizeFormatted || formatFileSize(attachment.file_size)}
                    </span>
                    <button onClick={(e) => { e.stopPropagation(); onDelete(attachment); }}
                        style={{
                            background: 'none', border: 'none', color: 'var(--danger)',
                            fontSize: 14, cursor: 'pointer', padding: '2px 6px', borderRadius: 4
                        }}
                    >🗑️</button>
                </div>
            </div>
        </div>
    )
}

// 上传按钮组件
function UploadButton({ icon, label, onClick, disabled }) {
    return (
        <button onClick={onClick} disabled={disabled}
            style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                justifyContent: 'center', gap: 4, padding: '12px 8px',
                background: 'var(--bg-card)', border: '2px dashed var(--border-color)',
                borderRadius: 12, cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.5 : 1, transition: 'all 0.2s ease',
                minWidth: 70, fontFamily: 'inherit'
            }}
        >
            <span style={{ fontSize: 22 }}>{icon}</span>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 500 }}>{label}</span>
        </button>
    )
}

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

// 主组件
export default function AttachmentManager({ noteId, onAttachmentsChange }) {
    const [attachments, setAttachments] = useState([])
    const [uploading, setUploading] = useState(false)
    const [uploadProgress, setUploadProgress] = useState(0)
    const [previewImage, setPreviewImage] = useState(null)
    const [galleryOpen, setGalleryOpen] = useState(false)
    const [galleryStartIndex, setGalleryStartIndex] = useState(0)
    const [error, setError] = useState('')
    const [confirmMsg, setConfirmMsg] = useState('')
    const [pendingDelete, setPendingDelete] = useState(null)

    const fileInputRef = useRef(null)
    const imageInputRef = useRef(null)
    const cameraInputRef = useRef(null)
    const xhrRef = useRef(null)
    const errorTimerRef = useRef(null)

    // 加载附件列表
    useEffect(() => {
        if (noteId) loadAttachments()
    }, [noteId])

    // 错误提示3秒后自动消失
    useEffect(() => {
        if (error) {
            if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
            errorTimerRef.current = setTimeout(() => setError(''), 3000)
        }
        return () => { if (errorTimerRef.current) clearTimeout(errorTimerRef.current) }
    }, [error])

    // 图片列表（useMemo缓存）
    const imageAttachments = useMemo(() => attachments.filter(a => a.category === 'image'), [attachments])

    async function loadAttachments() {
        try {
            const res = await api.get(`/attachments/note/${noteId}`)
            if (res.code === 200) {
                setAttachments(res.data || [])
                onAttachmentsChange?.(res.data || [])
            }
        } catch (e) {
            console.error('加载附件失败:', e)
        }
    }

    // 通用上传处理
    async function handleUpload(files) {
        if (!files || files.length === 0) return

        setUploading(true)
        setUploadProgress(0)
        setError('')

        try {
            const formData = new FormData()
            for (const file of files) {
                formData.append('files', file)
            }
            if (noteId) formData.append('noteId', noteId)

            const token = getToken()
            const baseURL = api.defaults.baseURL

            const xhr = new XMLHttpRequest()
            xhrRef.current = xhr

            xhr.upload.addEventListener('progress', (e) => {
                if (e.lengthComputable) {
                    setUploadProgress(Math.round((e.loaded / e.total) * 100))
                }
            })

            const result = await new Promise((resolve, reject) => {
                xhr.onload = () => {
                    try { resolve(JSON.parse(xhr.responseText)) }
                    catch { reject(new Error('解析响应失败')) }
                }
                xhr.onerror = () => reject(new Error('上传失败'))
                xhr.onabort = () => reject(new Error('上传已取消'))

                xhr.open('POST', `${baseURL}/attachments/upload-multiple`)
                if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
                xhr.send(formData)
            })

            if (result.code === 200) {
                setAttachments(prev => [...result.data, ...prev])
                onAttachmentsChange?.([...result.data, ...attachments])
            } else {
                setError(result.message || '上传失败')
            }
        } catch (e) {
            if (e.message !== '上传已取消') {
                setError(e.message || '上传失败')
            }
        } finally {
            setUploading(false)
            setUploadProgress(0)
            xhrRef.current = null
        }
    }

    // 取消上传
    function cancelUpload() {
        if (xhrRef.current) {
            xhrRef.current.abort()
        }
    }

    // 文件选择处理
    function handleFileSelect(e) {
        const files = Array.from(e.target.files || [])
        if (files.length > 0) handleUpload(files)
        e.target.value = ''
    }

    // 预览图片（使用画廊组件）
    function handlePreview(attachment) {
        const idx = imageAttachments.findIndex(a => a.id === attachment.id)
        if (idx >= 0 && imageAttachments.length > 1) {
            setGalleryStartIndex(idx)
            setGalleryOpen(true)
        } else {
            // 单张图片用简单预览
            setPreviewImage(getAuthenticatedFileURL(attachment.id))
        }
    }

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
    function handleDeleteRequest(attachment) {
        setConfirmMsg(`确认删除「${attachment.original_name}」？`)
        setPendingDelete(attachment)
    }

    async function confirmDelete() {
        setConfirmMsg('')
        if (!pendingDelete) return
        try {
            const res = await api.delete(`/attachments/${pendingDelete.id}`)
            if (res.code === 200) {
                const newList = attachments.filter(a => a.id !== pendingDelete.id)
                setAttachments(newList)
                onAttachmentsChange?.(newList)
            } else {
                setError(res.message || '删除失败')
            }
        } catch {
            setError('删除失败')
        }
        setPendingDelete(null)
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

            {/* 上传按钮组 */}
            <div style={{
                display: 'flex', gap: 10, marginBottom: 14,
                overflowX: 'auto', paddingBottom: 4
            }}>
                <UploadButton icon="📷" label="拍照" onClick={() => cameraInputRef.current?.click()} disabled={uploading} />
                <UploadButton icon="🖼️" label="图片" onClick={() => imageInputRef.current?.click()} disabled={uploading} />
                <UploadButton icon="📄" label="文件" onClick={() => fileInputRef.current?.click()} disabled={uploading} />
            </div>

            {/* 隐藏的文件输入 */}
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment"
                style={{ display: 'none' }} onChange={handleFileSelect} />
            <input ref={imageInputRef} type="file" accept="image/*" multiple
                style={{ display: 'none' }} onChange={handleFileSelect} />
            <input ref={fileInputRef} type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.mp3,.wav,.mp4,.mov,image/*"
                multiple style={{ display: 'none' }} onChange={handleFileSelect} />

            {/* 上传进度 */}
            {uploading && (
                <div style={{
                    background: 'var(--summary-gradient)', borderRadius: 12,
                    padding: 14, marginBottom: 12, border: '1px solid var(--summary-border-color)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                        <div className="spinner" style={{ width: 18, height: 18 }} />
                        <span style={{ fontSize: 13, color: 'var(--primary)', flex: 1 }}>
                            上传中... {uploadProgress}%
                        </span>
                        <button onClick={cancelUpload} style={{
                            background: 'rgba(239,68,68,0.1)', border: 'none',
                            color: 'var(--danger)', fontSize: 12, padding: '4px 10px',
                            borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit'
                        }}>取消</button>
                    </div>
                    <div style={{ height: 4, background: 'var(--border-color)', borderRadius: 2, overflow: 'hidden' }}>
                        <div style={{
                            width: `${uploadProgress}%`, height: '100%',
                            background: 'var(--primary)', transition: 'width 0.3s ease'
                        }} />
                    </div>
                </div>
            )}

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
                            onDelete={handleDeleteRequest} onPreview={handlePreview} onDownload={handleDownload}
                        />
                    ))}
                </div>
            ) : (
                <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text-muted)', fontSize: 12 }}>
                    暂无附件，点击上方按钮添加
                </div>
            )}

            {/* 图片预览弹窗 */}
            <ImagePreviewModal src={previewImage} onClose={() => setPreviewImage(null)} />

            {/* 图片画廊 */}
            {galleryOpen && imageAttachments.length > 0 && (
                <ImageGallery
                    attachments={imageAttachments}
                    startIndex={galleryStartIndex}
                    onClose={() => setGalleryOpen(false)}
                />
            )}

            {/* 删除确认弹窗 */}
            <ConfirmDialog
                message={confirmMsg}
                onConfirm={confirmDelete}
                onCancel={() => { setConfirmMsg(''); setPendingDelete(null) }}
            />

            {/* 悬浮样式 */}
            <style>{`
                .attachment-hover-overlay { opacity: 0 !important; }
                .attachment-hover-overlay:hover { opacity: 1 !important; }
            `}</style>
        </div>
    )
}
