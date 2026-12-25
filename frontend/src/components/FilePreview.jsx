import PrivateFile from './PrivateFile'
import { formatFileSize } from '../utils/fileSize'
import { FILE_ICONS } from './attachments/categories'
import { ImageGallery } from './attachments/ImageGallery'

export { ImageGallery }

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
                    <PrivateFile id={img.id} alt={img.original_name}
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

// 音频播放组件（短期凭证认证）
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
            <PrivateFile as="audio" controls style={{ width: '100%', height: 36 }}
                id={attachment.id}
            />
        </div>
    )
}

// 视频播放组件（短期凭证认证）
export function VideoPlayer({ attachment }) {
    return (
        <div style={{ borderRadius: 12, overflow: 'hidden', marginTop: 8, background: '#000' }}>
            <PrivateFile as="video" controls style={{ width: '100%', maxHeight: 300 }}
                id={attachment.id}
            >
                您的浏览器不支持视频播放
            </PrivateFile>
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
