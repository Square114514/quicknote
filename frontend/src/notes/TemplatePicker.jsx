import { useEffect, useState } from 'react'
import api from '../api'

export default function TemplatePicker({ onSelect, onClose }) {
    const [templates, setTemplates] = useState([])
    const [error, setError] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        api.get('/notes/templates/list', { signal }).then(res => {
            if (!signal.aborted) setTemplates(res.data || [])
        }).catch(() => {
            if (!signal.aborted) setError(true)
        })
        return () => controller.abort()
    }, [])

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <h3 className="modal-title" style={{ margin: 0 }}>选择模板</h3>
                    <button className="modal-close" onClick={onClose}>×</button>
                </div>
                <div style={{
                    fontSize: 12, color: 'var(--text-muted)', marginBottom: 14
                }}>
                    选择一个模板快速开始，或创建空白笔记
                </div>

                {/* 空白笔记 */}
                <div onClick={() => onSelect(null)} style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    padding: '14px 16px', borderRadius: 12,
                    background: 'var(--bg-card)',
                    border: '1.5px dashed var(--border-color)',
                    cursor: 'pointer', marginBottom: 8,
                    transition: 'all 0.2s ease'
                }}>
                    <div style={{ fontSize: 24 }}>📝</div>
                    <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>空白笔记</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            从零开始创建
                        </div>
                    </div>
                    <span style={{ color: 'var(--text-muted)', fontSize: 18 }}>›</span>
                </div>

                {error && <p role="alert">模板加载失败，仍可创建空白笔记</p>}
                {/* 模板列表 */}
                {templates.length > 0 && (
                    <>
                        <div style={{
                            fontSize: 12, color: 'var(--text-muted)',
                            marginTop: 14, marginBottom: 8, padding: '0 4px'
                        }}>
                            使用模板
                        </div>
                        <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                            {templates.map(tpl => {
                                const icons = {
                                    '工作': '💼', '学习': '📚', '生活': '🌿',
                                    '灵感': '💡', '通用': '📄'
                                }
                                const icon = icons[tpl.category] || '📄'
                                return (
                                    <div key={tpl.id} onClick={() => onSelect(tpl)} style={{
                                        display: 'flex', alignItems: 'center', gap: 12,
                                        padding: '12px 14px', borderRadius: 10,
                                        background: 'var(--bg-secondary)',
                                        cursor: 'pointer', marginBottom: 6,
                                        transition: 'all 0.2s ease'
                                    }}>
                                        <div style={{ fontSize: 22 }}>{icon}</div>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{
                                                fontSize: 13, fontWeight: 500, color: 'var(--text-primary)',
                                                marginBottom: 2
                                            }}>{tpl.name}</div>
                                            <div style={{
                                                fontSize: 11, color: 'var(--text-muted)',
                                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                                            }}>
                                                {tpl.category} · 已使用 {tpl.usage_count || 0} 次
                                            </div>
                                        </div>
                                        <span style={{ color: 'var(--text-muted)', fontSize: 16 }}>›</span>
                                    </div>
                                )
                            })}
                        </div>
                    </>
                )}
            </div>
        </div>
    )
}
