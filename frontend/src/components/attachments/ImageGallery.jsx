import { useState, useEffect, useCallback } from 'react'
import PrivateFile from '../PrivateFile'

// 图片预览弹窗
export function ImagePreviewModal({ src, onClose }) {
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
            <PrivateFile id={src} alt="预览"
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

// 图片画廊组件
export function ImageGallery({ attachments, startIndex = 0, onClose }) {
    const [selectedIndex, setCurrentIndex] = useState(startIndex)
    const images = attachments.filter(a => a.category === 'image')

    const currentIndex = Math.max(0, Math.min(selectedIndex, images.length - 1))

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
            <PrivateFile id={currentImage.id}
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
                            <PrivateFile id={img.id} alt=""
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
