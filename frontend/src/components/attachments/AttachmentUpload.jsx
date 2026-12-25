import { useEffect, useRef, useState } from 'react'
import api, { getToken, canUse } from '../../api'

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

export default function AttachmentUpload({ noteId, onUploaded, onError }) {
    const [uploading, setUploading] = useState(false)
    const [uploadProgress, setUploadProgress] = useState(0)
    const fileInputRef = useRef(null)
    const imageInputRef = useRef(null)
    const cameraInputRef = useRef(null)
    const xhrRef = useRef(null)

    useEffect(() => () => xhrRef.current?.abort(), [])

    // 通用上传处理
    async function handleUpload(files) {
        if (!files || files.length === 0) return

        setUploading(true)
        setUploadProgress(0)
        onError('')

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
                onUploaded(result.data)
            } else {
                onError(result.message || '上传失败')
            }
        } catch (e) {
            if (e.message !== '上传已取消') {
                onError(e.message || '上传失败')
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

    return (
        <>
            {!canUse('upload') && <p>未开通上传，已有附件仍可使用</p>}
            <div style={{
                display: 'flex', gap: 10, marginBottom: 14,
                overflowX: 'auto', paddingBottom: 4
            }}>
                <UploadButton icon="📷" label="拍照" onClick={() => cameraInputRef.current?.click()} disabled={uploading || !canUse('upload')} />
                <UploadButton icon="🖼️" label="图片" onClick={() => imageInputRef.current?.click()} disabled={uploading || !canUse('upload')} />
                <UploadButton icon="📄" label="文件" onClick={() => fileInputRef.current?.click()} disabled={uploading || !canUse('upload')} />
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
        </>
    )
}
