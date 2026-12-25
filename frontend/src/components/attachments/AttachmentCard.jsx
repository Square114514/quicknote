import PrivateFile from '../PrivateFile'
import { formatFileSize } from '../../utils/fileSize'
import { FILE_ICONS } from './categories'

export default function AttachmentCard({ attachment, onDelete, onPreview, onDownload }) {
    const isImage = attachment.category === 'image'
    const isAudio = attachment.category === 'audio'
    const isVideo = attachment.category === 'video'

    return (
        <div style={{
            background: 'var(--bg-card)', borderRadius: 12,
            border: '1px solid var(--border-color)', overflow: 'hidden',
            transition: 'all 0.2s ease', boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
        }}>
            {/* 预览区域 */}
            <div
                onClick={() => isImage ? onPreview(attachment.id) : onDownload(attachment)}
                style={{
                    height: isAudio ? 'auto' : isVideo ? 'auto' : 100,
                    background: isImage ? '#f3f4f6' : 'linear-gradient(135deg, #f8fafc, #f1f5f9)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer', position: 'relative', overflow: 'hidden'
                }}
            >
                {isImage && attachment.thumbnail_path ? (
                    <PrivateFile thumbnail id={attachment.id}
                        alt={attachment.original_name}
                        style={{ width: '100%', height: 100, objectFit: 'cover' }}
                    />
                ) : isAudio ? (
                    <div style={{ padding: '8px 10px', width: '100%' }}>
                        <PrivateFile as="audio" controls style={{ width: '100%', height: 36 }}
                            id={attachment.id}
                            onClick={e => e.stopPropagation()}
                        />
                    </div>
                ) : isVideo ? (
                    <PrivateFile as="video" controls style={{ width: '100%', maxHeight: 150 }}
                        id={attachment.id}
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
                    <button aria-label={`删除附件 ${attachment.original_name}`} onClick={(e) => { e.stopPropagation(); onDelete(attachment); }}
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
