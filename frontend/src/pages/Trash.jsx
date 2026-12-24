/**
 * 回收站页面 - 未永久清理前可恢复
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'

// 自定义确认弹窗
function ConfirmDialog({ message, onConfirm, onCancel, confirmText = '确定', danger = true }) {
    if (!message) return null
    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.5)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', zIndex: 10001
        }} onClick={onCancel}>
            <div onClick={e => e.stopPropagation()} style={{
                background: 'var(--bg-card)', borderRadius: 16, padding: 24,
                maxWidth: 320, width: '90%', boxShadow: '0 20px 60px rgba(0,0,0,0.2)'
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
                        background: danger ? 'var(--danger)' : 'var(--primary)', color: '#fff',
                        cursor: 'pointer', fontFamily: 'inherit', fontSize: 13
                    }}>{confirmText}</button>
                </div>
            </div>
        </div>
    )
}

export default function Trash() {
    const navigate = useNavigate()
    const [notes, setNotes] = useState([])
    const [loading, setLoading] = useState(true)
    const [confirmDialog, setConfirmDialog] = useState(null)
    const [toast, setToast] = useState('')


    useEffect(() => {
        if (toast) {
            const timer = setTimeout(() => setToast(''), 2500)
            return () => clearTimeout(timer)
        }
    }, [toast])

    useEffect(() => {
        async function loadTrash() {
            try {
                const res = await api.get('/notes/trash/list')
                if (res.code === 200) setNotes(res.data || [])
            } catch (e) {
                console.error('加载回收站失败:', e)
            }
            setLoading(false)
        }
        loadTrash()
    }, [])

    async function handleRestore(id) {
        try {
            const res = await api.put(`/notes/trash/${id}/restore`)
            if (res.code === 200) {
                setNotes(notes.filter(n => n.id !== id))
                setToast('✅ 已恢复')
            } else {
                setToast('❌ ' + (res.message || '恢复失败'))
            }
        } catch {
            setToast('❌ 恢复失败')
        }
    }

    function handleDelete(note) {
        setConfirmDialog({
            message: `彻底删除「${note.title || '无标题'}」？此操作不可撤销！`,
            confirmText: '彻底删除',
            onConfirm: async () => {
                setConfirmDialog(null)
                try {
                    const res = await api.delete(`/notes/trash/${note.id}`)
                    if (res.code === 200) {
                        setNotes(notes.filter(n => n.id !== note.id))
                        setToast('已彻底删除')
                    } else {
                        setToast('❌ ' + (res.message || '删除失败'))
                    }
                } catch {
                    setToast('❌ 删除失败')
                }
            }
        })
    }

    function handleEmpty() {
        if (notes.length === 0) return
        setConfirmDialog({
            message: `确定要清空回收站？将彻底删除全部 ${notes.length} 条笔记，此操作不可撤销！`,
            confirmText: '清空回收站',
            onConfirm: async () => {
                setConfirmDialog(null)
                try {
                    const res = await api.delete('/notes/trash/empty/all')
                    if (res.code === 200) {
                        setNotes([])
                        setToast(res.message)
                    } else {
                        setToast('❌ ' + (res.message || '清空失败'))
                    }
                } catch {
                    setToast('❌ 清空失败')
                }
            }
        })
    }

    return (
        <div className="notes-page">
            <div className="page-header-bar" style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button onClick={() => navigate(-1)} style={{
                        background: 'var(--bg-card)', border: '1px solid var(--border-color)',
                        borderRadius: 10, width: 36, height: 36, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: 'var(--text-primary)', fontFamily: 'inherit'
                    }}>
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <polyline points="15 18 9 12 15 6" />
                        </svg>
                    </button>
                    <h1 className="page-title-text" style={{ margin: 0 }}>🗑️ 回收站</h1>
                </div>
                {notes.length > 0 && (
                    <button onClick={handleEmpty} style={{
                        background: 'var(--msg-error-bg)', color: 'var(--danger)',
                        border: 'none', padding: '6px 14px', borderRadius: 10,
                        fontSize: 12, cursor: 'pointer', fontFamily: 'inherit'
                    }}>清空</button>
                )}
            </div>

            {/* 提示横幅 */}
            <div style={{
                background: 'var(--summary-gradient)',
                border: '1px solid var(--summary-border-color)',
                borderRadius: 12, padding: '10px 14px', marginBottom: 14,
                fontSize: 12, color: 'var(--text-secondary)',
                display: 'flex', alignItems: 'center', gap: 8
            }}>
                <span style={{ fontSize: 16 }}>💡</span>
                <span>已删除的笔记<strong>30 天后可由管理员清理</strong>，可在此期间恢复</span>
            </div>

            {loading ? (
                <div className="loading"><div className="spinner" /></div>
            ) : notes.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-state-icon">🗑️</div>
                    <div className="empty-state-text">回收站为空</div>
                </div>
            ) : (
                notes.map(note => {
                    const daysLeft = Math.max(0, 30 - (note.days_in_trash || 0))
                    const isUrgent = daysLeft <= 3
                    return (
                        <div key={note.id} className="note-card" style={{ position: 'relative' }}>
                            <div className="note-card-title" style={{
                                color: 'var(--text-secondary)',
                                textDecoration: 'line-through',
                                textDecorationColor: 'var(--text-muted)'
                            }}>
                                {note.title || '无标题'}
                            </div>
                            <div className="note-card-summary">
                                {note.summary || note.content?.substring(0, 80) || '（无内容）'}
                            </div>
                            <div className="note-card-footer">
                                <div className="note-card-tags">
                                    <span className="tag-badge">{note.category}</span>
                                    <span className="tag-badge" style={{
                                        background: isUrgent ? 'var(--msg-error-bg)' : 'var(--bg-secondary)',
                                        color: isUrgent ? 'var(--danger)' : 'var(--text-muted)'
                                    }}>
                                        {daysLeft > 0 ? `${daysLeft}天后可清理` : '可由管理员清理'}
                                    </span>
                                </div>
                                <span className="note-card-time">
                                    {new Date(note.deleted_at).toLocaleDateString()} 删除
                                </span>
                            </div>
                            {/* 操作按钮 */}
                            <div style={{
                                display: 'flex', gap: 8, marginTop: 12,
                                paddingTop: 12, borderTop: '1px solid var(--border-color)'
                            }}>
                                <button onClick={() => handleRestore(note.id)} style={{
                                    flex: 1, padding: '8px', borderRadius: 8,
                                    border: '1px solid var(--primary)',
                                    background: 'transparent', color: 'var(--primary)',
                                    cursor: 'pointer', fontSize: 13, fontFamily: 'inherit',
                                    fontWeight: 500
                                }}>♻️ 恢复</button>
                                <button onClick={() => handleDelete(note)} style={{
                                    flex: 1, padding: '8px', borderRadius: 8,
                                    border: 'none', background: 'var(--msg-error-bg)',
                                    color: 'var(--danger)', cursor: 'pointer',
                                    fontSize: 13, fontFamily: 'inherit', fontWeight: 500
                                }}>🗑️ 彻底删除</button>
                            </div>
                        </div>
                    )
                })
            )}

            {/* Toast 提示 */}
            {toast && (
                <div style={{
                    position: 'fixed', bottom: 80, left: '50%',
                    transform: 'translateX(-50%)',
                    background: 'rgba(0,0,0,0.85)', color: '#fff',
                    padding: '10px 20px', borderRadius: 20,
                    fontSize: 13, zIndex: 10000,
                    boxShadow: '0 4px 16px rgba(0,0,0,0.2)'
                }}>{toast}</div>
            )}

            {/* 确认对话框 */}
            {confirmDialog && (
                <ConfirmDialog
                    message={confirmDialog.message}
                    confirmText={confirmDialog.confirmText}
                    onConfirm={confirmDialog.onConfirm}
                    onCancel={() => setConfirmDialog(null)}
                />
            )}
        </div>
    )
}
