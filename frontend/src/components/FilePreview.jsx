/**
 * 文件预览组件 - 支持图片画廊、音视频播放
 * 
 * 优化：支持 startIndex、ESC/方向键操作、query token 认证
 */
import { useState, useEffect, useCallback } from 'react'
import api, { getToken } from '../api'
import { formatFileSize } from './AttachmentManager'

// 文件图标映射
const FILE_ICONS = {
    image: '🖼️', pdf: '📄', word: '📝', excel: '📊',
    ppt: '📽️', text: '📃', audio: '🎵', video: '🎬', other: '📎'
}

// 获取带认证的文件URL
function getAuthenticatedFileURL(attachmentId) {
    const token = getToken()
    const baseURL = api.defaults.baseURL.replace('/api', '')
    return `${baseURL}/api/attachments/file/${attachmentId}${token ? `?token=${token}` : ''}`
}

// 图片画廊组件
export function ImageGallery({ attachments, startIndex = 0, onClose }) {
    const [currentIndex, setCurrentIndex] = useState(startIndex)
    const images = attachments.filter(a => a.category === 'image')

    // 修正越界索引
    useEffect(() => {
        if (currentIndex >= images.length) setCurrentIndex(Math.max(0, images.length - 1))
    }, [images.length, currentIndex])

    // 键盘操作
    const handleKeyDown = useCallback((e) => {
        if (e.key === 'Escape') onClose()
        if (e.key === 'ArrowLeft') setCurrentIndex(i => (i - 1 + images.length) % images.length)
        if (e.key === 'ArrowRight') setCurrentIndex(i => (i + 1) % images.length)
    }, [onClose, images.length])

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [handleKeyDown])

    if (images.length === 0) return null

    const currentImage = images[currentIndex]

    return (
        <div onClick={onClose}
            style={{
                position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                background: 'rgba(0,0,0,0.95)', display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', zIndex: 10000
            }}
        >
            {/* 关闭按钮 */}
            <button onClick={onClose}
                style={{
                    position: 'absolute', top: 20, right: 20,
                    background: 'rgba(255,255,255,0.2)', border: 'none',
                    color: '#fff', fontSize: 24, width: 44, height: 44,
                    borderRadius: '50%', cursor: 'pointer', zIndex: 10001
                }}
            >×</button>

            {/* 图片计数 */}
            {images.length > 1 && (
                <div style={{
                    position: 'absolute', top: 20, left: '50%',
                    transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.6)',
                    color: '#fff', padding: '6px 16px', borderRadius: 20, fontSize: 14
                }}>
                    {currentIndex + 1} / {images.length}
                </div>
            )}

            {/* 主图片 */}
            <img src={getAuthenticatedFileURL(currentImage.id)}
                alt={currentImage.original_name}
                onClick={e => e.stopPropagation()}
                style={{ maxWidth: '90%', maxHeight: '80%', objectFit: 'contain', borderRadius: 8 }}
            />

            {/* 文件名 */}
            <div style={{
                color: 'rgba(255,255,255,0.8)', fontSize: 13, marginTop: 16,
                maxWidth: '80%', textAlign: 'center', overflow: 'hidden',
                textOverflow: 'ellipsis', whiteSpace: 'nowrap'
            }}>
                {currentImage.original_name}
            </div>

            {/* 导航按钮 */}
            {images.length > 1 && (
                <>
                    <button onClick={(e) => { e.stopPropagation(); setCurrentIndex(i => (i - 1 + images.length) % images.length) }}
                        style={{
                            position: 'absolute', left: 20, top: '50%', transform: 'translateY(-50%)',
                            background: 'rgba(255,255,255,0.2)', border: 'none', color: '#fff',
                            fontSize: 28, width: 50, height: 50, borderRadius: '50%', cursor: 'pointer'
                        }}
                    >‹</button>
                    <button onClick={(e) => { e.stopPropagation(); setCurrentIndex(i => (i + 1) % images.length) }}
                        style={{
                            position: 'absolute', right: 20, top: '50%', transform: 'translateY(-50%)',
                            background: 'rgba(255,255,255,0.2)', border: 'none', color: '#fff',
                            fontSize: 28, width: 50, height: 50, borderRadius: '50%', cursor: 'pointer'
                        }}
                    >›</button>
                </>
            )}

            {/* 缩略图条 */}
            {images.length > 1 && (
                <div style={{
                    display: 'flex', gap: 8, marginTop: 16, padding: '8px 12px',
                    background: 'rgba(0,0,0,0.5)', borderRadius: 12,
                    maxWidth: '90%', overflowX: 'auto'
                }}>
                    {images.map((img, idx) => (
                        <div key={img.id}
                            onClick={(e) => { e.stopPropagation(); setCurrentIndex(idx) }}
                            style={{
                                width: 50, height: 50, borderRadius: 6, overflow: 'hidden',
                                border: idx === currentIndex ? '2px solid #fff' : '2px solid transparent',
                                opacity: idx === currentIndex ? 1 : 0.6, cursor: 'pointer', flexShrink: 0
                            }}
                        >
                            <img src={getAuthenticatedFileURL(img.id)} alt=""
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}

// 内嵌图片网格展示组件
export function InlineImageGrid({ attachments, onImageClick }) {
    const images = attachments.filter(a => a.category === 'image')
    if (images.length === 0) return null

    const getGridStyle = () => {
        if (images.length === 1) return { gridTemplateColumns: '1fr', maxWidth: 300 }
        if (images.length === 2) return { gridTemplateColumns: '1fr 1fr' }
        return { gridTemplateColumns: 'repeat(3, 1fr)' }
    }

    return (
        <div style={{ display: 'grid', gap: 6, marginTop: 12, marginBottom: 8, ...getGridStyle() }}>
            {images.slice(0, 9).map((img, idx) => (
                <div key={img.id} onClick={() => onImageClick(idx)}
                    style={{
                        aspectRatio: images.length === 1 ? 'auto' : '1', borderRadius: 8,
                        overflow: 'hidden', cursor: 'pointer', position: 'relative', background: '#f3f4f6'
                    }}
                >
                    <img src={getAuthenticatedFileURL(img.id)} alt={img.original_name}
                        style={{
                            width: '100%', height: images.length === 1 ? 'auto' : '100%',
                            maxHeight: images.length === 1 ? 300 : undefined, objectFit: 'cover'
                        }}
                    />
                    {idx === 8 && images.length > 9 && (
                        <div style={{
                            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                            background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center',
                            justifyContent: 'center', color: '#fff', fontSize: 18, fontWeight: 600
                        }}>+{images.length - 9}</div>
                    )}
                </div>
            ))}
        </div>
    )
}

// 文件列表展示组件
export function FileList({ attachments, onDownload }) {
    const files = attachments.filter(a => a.category !== 'image')
    if (files.length === 0) return null

    return (
        <div style={{ marginTop: 12 }}>
            {files.map(file => (
                <div key={file.id} onClick={() => onDownload(file)}
                    style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        padding: '10px 12px', background: 'var(--bg-secondary)',
                        borderRadius: 10, marginBottom: 6, cursor: 'pointer', transition: 'background 0.2s'
                    }}
                >
                    <span style={{ fontSize: 24 }}>{FILE_ICONS[file.category] || '📎'}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{
                            fontSize: 13, fontWeight: 500, color: 'var(--text-primary)',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                        }}>{file.original_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {file.sizeFormatted || formatFileSize(file.file_size)}
                        </div>
                    </div>
                    <span style={{ fontSize: 18, color: 'var(--primary)' }}>⬇️</span>
                </div>
            ))}
        </div>
    )
}

// 音频播放组件（query token认证）
export function AudioPlayer({ attachment }) {
    return (
        <div style={{ padding: '12px 14px', background: 'var(--bg-secondary)', borderRadius: 12, marginTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <span style={{ fontSize: 20 }}>🎵</span>
                <span style={{
                    fontSize: 13, color: 'var(--text-primary)', flex: 1,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                }}>{attachment.original_name}</span>
            </div>
            <audio controls style={{ width: '100%', height: 36 }}
                src={getAuthenticatedFileURL(attachment.id)}
            />
        </div>
    )
}

// 视频播放组件（query token认证）
export function VideoPlayer({ attachment }) {
    return (
        <div style={{ borderRadius: 12, overflow: 'hidden', marginTop: 8, background: '#000' }}>
            <video controls style={{ width: '100%', maxHeight: 300 }}
                src={getAuthenticatedFileURL(attachment.id)}
            >
                您的浏览器不支持视频播放
            </video>
            <div style={{
                padding: '8px 12px', background: 'var(--bg-secondary)',
                fontSize: 12, color: 'var(--text-secondary)'
            }}>
                🎬 {attachment.original_name}
            </div>
        </div>
    )
}

export default {
    ImageGallery,
    InlineImageGrid,
    FileList,
    AudioPlayer,
    VideoPlayer
}
