import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import api, { getUser, clearAuth, setAuth, updateUser } from '../api'
import { getTheme, setTheme } from '../theme'

export default function Profile() {
    const navigate = useNavigate()
    const [user, setUserState] = useState(getUser())
    const [tags, setTags] = useState([])
    const [noteCount, setNoteCount] = useState(0)
    const [scheduleCount, setScheduleCount] = useState(0)
    const [aiUsage, setAiUsage] = useState(null)


    useEffect(() => {
        async function loadData() {
            try {
                const [notesRes, schedulesRes, tagsRes] = await Promise.all([
                    api.get('/notes'),
                    api.get('/schedules'),
                    api.get('/tags')
                ])
                if (notesRes.code === 200) setNoteCount(notesRes.data.length)
                if (schedulesRes.code === 200) setScheduleCount(schedulesRes.data.length)
                if (tagsRes.code === 200) setTags(tagsRes.data)
            } catch { /* 保留初始值 */ }
        }

        async function loadAIUsage() {
            try {
                const res = await api.get('/ai/usage')
                setAiUsage(res.code === 200 ? res.data : {error:true})
            } catch { setAiUsage({error:true}) }
        }

        loadData()
        loadAIUsage()
    }, [])

    function handleLogout() {
        clearAuth()
        navigate('/login')
    }

    // 修改资料弹窗
    const [showEditModal, setShowEditModal] = useState(false)
    const [editUsername, setEditUsername] = useState('')
    const [editNickname, setEditNickname] = useState('')
    const [oldPassword, setOldPassword] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [editMsg, setEditMsg] = useState('')
    const [editSaving, setEditSaving] = useState(false)
    const [darkMode, setDarkMode] = useState(() => getTheme() === 'dark')

    function openEditModal() {
        setEditUsername(user?.username || '')
        setEditNickname(user?.nickname || '')
        setOldPassword('')
        setNewPassword('')
        setEditMsg('')
        setShowEditModal(true)
    }

    async function handleSaveProfile() {
        setEditSaving(true)
        setEditMsg('')
        try {
            const body = { username: editUsername, nickname: editNickname }
            if (newPassword) { body.oldPassword = oldPassword; body.newPassword = newPassword }
            const res = await api.put('/auth/profile', body)
            if (res.code === 200 && res.data) {
                setAuth(res.data.token, res.data.user)
                updateUser(res.data.user)
                setUserState(res.data.user)
                setEditMsg('✅ 修改成功')
                setTimeout(() => { setShowEditModal(false); setEditMsg('') }, 1500)
            } else {
                setEditMsg('❌ ' + (res.message || '修改失败'))
            }
        } catch (error) {
            setEditMsg(error.message)
        }
        setEditSaving(false)
    }

    const roleMap = { user: '普通用户', premium: '高级用户', admin: '管理员' }

    return (
        <div className="profile-page">
            <div className="profile-header">
                <div className="profile-avatar">
                    {(user?.nickname || user?.username || 'U')[0].toUpperCase()}
                </div>
                <div className="profile-name">{user?.nickname || user?.username}</div>
                <div className="profile-role">{roleMap[user?.role] || '普通用户'}</div>
            </div>

            <div className="profile-section">
                <div className="profile-theme-row">
                    <span>深色模式</span>
                    <button
                        type="button"
                        className={`theme-switch${darkMode ? ' is-dark' : ''}`}
                        role="switch"
                        aria-label="深色模式"
                        aria-checked={darkMode}
                        title="切换浅色/深色"
                        onClick={() => {
                            const next = darkMode ? 'light' : 'dark'
                            setTheme(next)
                            setDarkMode(next === 'dark')
                        }}
                    />
                </div>
            </div>

            <div className="profile-section">
                <div className="profile-section-title">功能权限</div>
                {!aiUsage ? <p>加载中…</p> : aiUsage.error ? <p>权限读取失败</p> : <>
                <p>AI 助手 · {!aiUsage.ai ? '未授权' : !aiUsage.available ? '暂不可用' : `今日已用 ${aiUsage.used}/${aiUsage.limit} 次`}</p>
                <p>语音识别 · {!aiUsage.voice ? '未授权' : aiUsage.voiceAvailable ? '已开通' : '暂不可用'}</p>
                <p>附件上传 · {aiUsage.upload ? '已开通' : '未授权'}</p>
                </>}
            </div>

            <div className="profile-section">
                <div className="profile-section-title">数据统计</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                    <div style={{ textAlign: 'center', padding: 16, background: 'var(--stat-note-bg)', borderRadius: 12 }}>
                        <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--primary)' }}>{noteCount}</div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>笔记数</div>
                    </div>
                    <div style={{ textAlign: 'center', padding: 16, background: 'var(--stat-schedule-bg)', borderRadius: 12 }}>
                        <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--success)' }}>{scheduleCount}</div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>日程数</div>
                    </div>
                    <div style={{ textAlign: 'center', padding: 16, background: 'var(--stat-ai-bg)', borderRadius: 12 }}>
                        <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--warning)' }}>{aiUsage?.used ?? '—'}</div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>今日 AI 使用</div>
                    </div>
                </div>
            </div>

            <div className="profile-section">
                <div className="profile-section-title">全局标签</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {tags.map(tag => (
                        <span key={tag.id} className="tag-badge" style={{ background: tag.color + '20', color: tag.color, padding: '4px 12px', fontSize: 13 }}>
                            {tag.name}
                        </span>
                    ))}
                    {tags.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>暂无标签</span>}
                </div>
            </div>

            <div className="profile-section">
                <div className="profile-section-title">账号信息</div>
                <div className="profile-item">
                    <span className="profile-item-label">用户名</span>
                    <span className="profile-item-value">{user?.username}</span>
                </div>
                <div className="profile-item">
                    <span className="profile-item-label">角色</span>
                    <span className="profile-item-value">{roleMap[user?.role] || '普通用户'}</span>
                </div>
                <div className="profile-item">
                    <span className="profile-item-label">注册时间</span>
                    <span className="profile-item-value">{user?.created_at ? new Date(user.created_at).toLocaleDateString() : '-'}</span>
                </div>
            </div>

            <button onClick={() => navigate('/share')} style={{
                width: '100%', padding: '14px 16px', borderRadius: 14,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)', fontSize: 14, fontWeight: 500,
                cursor: 'pointer', fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                marginBottom: 10, transition: 'all 0.2s ease'
            }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 18 }}>📥</span>
                    <span>打开分享 / 导入</span>
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 18 }}>›</span>
            </button>

            {/* 数据管理入口 */}
            <button onClick={() => navigate('/trash')} style={{
                width: '100%', padding: '14px 16px', borderRadius: 14,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)', fontSize: 14, fontWeight: 500,
                cursor: 'pointer', fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                marginBottom: 10, transition: 'all 0.2s ease'
            }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 18 }}>🗑️</span>
                    <span>回收站</span>
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 18 }}>›</span>
            </button>

            {/* 修改资料按钮 */}
            <button onClick={openEditModal} style={{
                width: '100%', padding: '14px 0', borderRadius: 14, border: 'none',
                background: 'linear-gradient(135deg, #6C63FF, #00D2FF)',
                color: '#fff', fontSize: 14, fontWeight: 600,
                cursor: 'pointer', fontFamily: 'inherit',
                boxShadow: '0 4px 15px rgba(108,99,255,0.3)',
                transition: 'all 0.3s ease', marginBottom: 8
            }}>
                ✏️ 修改用户名 / 密码
            </button>

            <button className="logout-btn" onClick={handleLogout}>退出登录</button>

            {/* 修改资料弹窗 */}
            {showEditModal && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(8px)',
                    WebkitBackdropFilter: 'blur(8px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    zIndex: 9999, padding: 20, animation: 'fadeIn 0.3s ease'
                }} onClick={() => !editSaving && setShowEditModal(false)}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: 'var(--bg-card)', borderRadius: 20, width: '100%', maxWidth: 360,
                        overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
                        animation: 'modalIn 0.3s ease'
                    }}>
                        <div style={{
                            background: 'linear-gradient(135deg, #6C63FF, #00D2FF)',
                            padding: '24px', textAlign: 'center'
                        }}>
                            <div style={{ fontSize: 36, marginBottom: 6 }}>✏️</div>
                            <div style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>修改资料</div>
                        </div>

                        <div style={{ padding: '20px' }}>
                            <div style={{ marginBottom: 14 }}>
                                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>用户名</div>
                                <input className="form-input" style={{ margin: 0, fontSize: 14 }}
                                    value={editUsername} onChange={e => setEditUsername(e.target.value)}
                                    placeholder="输入新用户名" />
                            </div>
                            <div style={{ marginBottom: 14 }}>
                                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>昵称</div>
                                <input className="form-input" style={{ margin: 0, fontSize: 14 }}
                                    value={editNickname} onChange={e => setEditNickname(e.target.value)}
                                    placeholder="输入昵称" />
                            </div>
                            <div style={{
                                height: 1, background: 'var(--divider-strong)', margin: '16px 0',
                            }} />
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
                                如需修改密码，请填写以下内容（不修改则留空）
                            </div>
                            <div style={{ marginBottom: 14 }}>
                                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>原密码</div>
                                <input className="form-input" type="password" style={{ margin: 0, fontSize: 14 }}
                                    value={oldPassword} onChange={e => setOldPassword(e.target.value)}
                                    placeholder="输入原密码" />
                            </div>
                            <div style={{ marginBottom: 16 }}>
                                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>新密码</div>
                                <input className="form-input" type="password" style={{ margin: 0, fontSize: 14 }}
                                    value={newPassword} onChange={e => setNewPassword(e.target.value)}
                                    placeholder="输入新密码" />
                            </div>

                            {editMsg && (
                                <div style={{
                                    padding: '10px 14px', borderRadius: 10, marginBottom: 12,
                                    background: editMsg.includes('✅') ? 'var(--msg-success-bg)' : 'var(--msg-error-bg)',
                                    color: editMsg.includes('✅') ? 'var(--success)' : 'var(--danger)',
                                    fontSize: 13, textAlign: 'center', fontWeight: 500
                                }}>
                                    {editMsg}
                                </div>
                            )}

                            <button onClick={handleSaveProfile} disabled={editSaving} style={{
                                width: '100%', padding: '13px 0', borderRadius: 14, border: 'none',
                                background: editSaving ? 'var(--btn-disabled-bg)' : 'linear-gradient(135deg, #6C63FF, #00D2FF)',
                                color: '#fff', fontSize: 15, fontWeight: 700,
                                cursor: editSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                                boxShadow: editSaving ? 'none' : '0 4px 15px rgba(108,99,255,0.3)',
                                transition: 'all 0.3s ease'
                            }}>
                                {editSaving ? '保存中...' : '💾 保存修改'}
                            </button>

                            <button onClick={() => setShowEditModal(false)} style={{
                                width: '100%', padding: '10px 0', marginTop: 8, border: 'none',
                                background: 'transparent', color: 'var(--text-muted)', fontSize: 13,
                                cursor: 'pointer', fontFamily: 'inherit'
                            }}>
                                取消
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    )
}
