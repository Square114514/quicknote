import {useState, useEffect, useRef} from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'

function BackupMenu() {
  const [restoring, setRestoring] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const handleBackup = async () => {
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${api.defaults.baseURL}/notes/backup/all`, {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })

      if (!res.ok) {
        throw new Error('下载失败')
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `notes_backup_${Date.now()}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)

      alert('备份成功！文件已下载')
    } catch {
      alert('备份失败：请先登录后重试')
    } finally {
      setMenuOpen(false)
    }
  }

  const handleRestore = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (!window.confirm('确定要从备份恢复笔记吗？')) return

    try {
      setRestoring(true)
      const token = localStorage.getItem('token')
      const text = await file.text()
      const backupData = JSON.parse(text)
      const res = await fetch(`${api.defaults.baseURL}/notes/backup/restore`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ backupData })
      })
      const data = await res.json()
      alert(data.message)
      window.location.reload()
    } catch {
      alert('恢复失败：文件格式错误')
    } finally {
      setRestoring(false)
      setMenuOpen(false)
      e.target.value = ''
    }
  }

  return (
    <div ref={menuRef} style={{ position: 'relative' }}>
      {/* 紫色三点按钮 */}
      <button
        type="button"
        onClick={() => setMenuOpen(!menuOpen)}
        disabled={restoring}
        className="backup-menu-trigger"
      >
        ⋮
      </button>

      {/* 下拉菜单 */}
      {menuOpen && (
        <div className="backup-menu-panel">
          <button type="button" className="backup-menu-item" onClick={handleBackup}>
            🔐 备份全部笔记
          </button>
          <div className="backup-menu-sep" />
          <label className="backup-menu-item">
            {restoring ? '♻️ 恢复中...' : '♻️ 从备份恢复'}
            <input
              type="file"
              accept=".json"
              onChange={handleRestore}
              style={{ display: 'none' }}
              disabled={restoring}
            />
          </label>
        </div>
      )}
    </div>
  )
}


const SORT_OPTIONS = [
    { value: 'updated_desc', label: '最近更新' },
    { value: 'updated_asc', label: '最早更新' },
    { value: 'created_desc', label: '最近创建' },
    { value: 'created_asc', label: '最早创建' },
    { value: 'title_asc', label: '标题 A→Z' },
    { value: 'title_desc', label: '标题 Z→A' },
]

function SortDropdown({ value, onChange }) {
    const [open, setOpen] = useState(false)
    const ref = useRef(null)
    const current = SORT_OPTIONS.find(o => o.value === value) || SORT_OPTIONS[0]

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (ref.current && !ref.current.contains(e.target)) setOpen(false)
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    return (
        <div ref={ref} className="notes-sort-dropdown">
            <button
                type="button"
                className="notes-sort-trigger"
                onClick={() => setOpen(v => !v)}
                aria-label="排序方式"
                aria-expanded={open}
                aria-haspopup="listbox"
            >
                <span>{current.label}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>
            {open && (
                <ul className="notes-sort-panel" role="listbox" aria-label="排序方式">
                    {SORT_OPTIONS.map(opt => (
                        <li key={opt.value} role="option" aria-selected={opt.value === value}>
                            <button
                                type="button"
                                className={`notes-sort-option${opt.value === value ? ' is-active' : ''}`}
                                onClick={() => {
                                    onChange(opt.value)
                                    setOpen(false)
                                }}
                            >
                                {opt.label}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

export default function Notes() {
    const [notes, setNotes] = useState([])
    const [search, setSearch] = useState('')
    const [category, setCategory] = useState('全部')
    const [sortBy, setSortBy] = useState(() => localStorage.getItem('notes_sort') || 'updated_desc')
    const [showAdd, setShowAdd] = useState(false)
    const [newTitle, setNewTitle] = useState('')
    const [newContent, setNewContent] = useState('')
    const [newCategory, setNewCategory] = useState('未分类')
    const [templates, setTemplates] = useState([])
    const [selectedTplId, setSelectedTplId] = useState(null)
    const [showTplPicker, setShowTplPicker] = useState(false)
    const navigate = useNavigate()

    const categories = ['全部', '未分类', '工作', '学习', '生活', '灵感', '待办']
    const editableCategories = ['未分类', '工作', '学习', '生活', '灵感', '待办']

    const [revision, setRevision] = useState(0)
    useEffect(() => { localStorage.setItem('notes_sort', sortBy) }, [sortBy])
    useEffect(() => {
        const controller = new AbortController()
        const params = { sort: sortBy }
        if (category !== '全部') params.category = category
        if (search) params.search = search
        api.get('/notes', { params, signal: controller.signal }).then(res => {
            if (res.code === 200 && !controller.signal.aborted) setNotes(res.data)
        }).catch(() => { /* 保留当前列表 */ })
        return () => controller.abort()
    }, [category, search, sortBy, revision])

    async function togglePin(e, note) {
        e.stopPropagation()
        try {
            const res = await api.put(`/notes/${note.id}`, { is_pinned: !note.is_pinned })
            if (res.code === 200) setRevision(n => n + 1)
        } catch { /* 保留当前状态 */ }
    }

    useEffect(() => {
        async function loadTemplates() {
            try {
                const res = await api.get('/notes/templates/list')
                if (res.code === 200) setTemplates(res.data || [])
            } catch { /* 保留当前状态 */ }
        }
        loadTemplates()
    }, [])

    function openCreate(template = null) {
        if (template) {
            setNewTitle(template.name)
            setNewContent(template.content)
            setNewCategory(template.category || '未分类')
            setSelectedTplId(template.id)
            // 通知后端使用次数+1（不阻塞）
            api.post(`/notes/templates/${template.id}/use`).catch(() => {})
        } else {
            setNewTitle('')
            setNewContent('')
            setNewCategory('未分类')
            setSelectedTplId(null)
        }
        setShowTplPicker(false)
        setShowAdd(true)
    }

    async function createNote() {
        if (!newTitle && !newContent) return
        try {
            const res = await api.post('/notes', {
                title: newTitle || '无标题',
                content: newContent,
                category: newCategory || '未分类'
            })
            if (res.code === 200) {
                setShowAdd(false)
                setNewTitle('')
                setNewContent('')
                setNewCategory('未分类')
                setSelectedTplId(null)
                navigate(`/notes/${res.data.id}`)
            }
        } catch { /* 保留当前状态 */ }
    }

    return (
        <div className="notes-page">
            <div className="page-header-bar" style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
            }}>
                <h1 className="page-title-text">我的笔记</h1>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{notes.length} 条</span>
                    <BackupMenu />
                </div>
            </div>

            <div className="search-bar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input placeholder="搜索笔记..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>

            <div className="notes-toolbar">
                <SortDropdown value={sortBy} onChange={setSortBy} />
            </div>

            <div className="filter-tags">
                {categories.map(c => (
                    <button key={c} className={`filter-tag ${category === c ? 'active' : ''}`}
                        onClick={() => setCategory(c)}>{c}</button>
                ))}
            </div>

            {notes.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-state-icon">📝</div>
                    <div className="empty-state-text">暂无笔记，点击 + 创建</div>
                </div>
            ) : (
                notes.map(note => (
                    <div
                        key={note.id}
                        className={`note-card ${note.is_pinned ? 'is-pinned' : ''}`}
                        style={{ position: 'relative' }}
                        onClick={() => navigate(`/notes/${note.id}`)}
                    >
                        <button
                            type="button"
                            className={`note-card-pin-btn ${note.is_pinned ? 'is-pinned' : ''}`}
                            onClick={e => togglePin(e, note)}
                            title={note.is_pinned ? '取消置顶' : '置顶'}
                            aria-label={note.is_pinned ? '取消置顶' : '置顶'}
                        >
                            {note.is_pinned ? '📌' : '📍'}
                        </button>
                        <div className="note-card-title" style={{ paddingRight: 36 }}>
                            {note.is_pinned ? <span style={{ marginRight: 4 }}>📌</span> : null}
                            {note.title || '无标题'}
                        </div>
                        <div className="note-card-summary">{note.summary || note.content?.substring(0, 80)}</div>
                        <div className="note-card-footer">
                            <div className="note-card-tags">
                                <span className="tag-badge">{note.category}</span>
                                {note.is_voice ? <span className="tag-badge tag-badge-voice">🎤</span> : null}
                            </div>
                            <span className="note-card-time">{new Date(note.updated_at || note.created_at).toLocaleDateString()}</span>
                        </div>
                    </div>
                ))
            )}

            <button className="fab" onClick={() => setShowTplPicker(true)}>+</button>

            {/* 模板选择器 */}
            {showTplPicker && (
                <div className="modal-overlay" onClick={() => setShowTplPicker(false)}>
                    <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <h3 className="modal-title" style={{ margin: 0 }}>选择模板</h3>
                            <button className="modal-close" onClick={() => setShowTplPicker(false)}>×</button>
                        </div>
                        <div style={{
                            fontSize: 12, color: 'var(--text-muted)', marginBottom: 14
                        }}>
                            选择一个模板快速开始，或创建空白笔记
                        </div>

                        {/* 空白笔记 */}
                        <div onClick={() => openCreate(null)} style={{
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
                                            <div key={tpl.id} onClick={() => openCreate(tpl)} style={{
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
            )}

            {showAdd && (
                <div className="modal-overlay" onClick={() => setShowAdd(false)}>
                    <div className="modal-box" onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <h3 className="modal-title" style={{ margin: 0 }}>
                                {selectedTplId ? '基于模板创建' : '新建笔记'}
                            </h3>
                            <button className="modal-close" onClick={() => setShowAdd(false)}>×</button>
                        </div>
                        <div className="form-group">
                            <label className="form-label">标题</label>
                            <input className="form-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="笔记标题" />
                        </div>
                        <div className="form-group">
                            <label className="form-label">分类</label>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {editableCategories.map(c => (
                                    <button key={c} type="button"
                                        onClick={() => setNewCategory(c)}
                                        style={{
                                            padding: '6px 12px', borderRadius: 16,
                                            border: 'none', fontSize: 12,
                                            background: newCategory === c ? 'var(--primary)' : 'var(--bg-secondary)',
                                            color: newCategory === c ? '#fff' : 'var(--text-secondary)',
                                            cursor: 'pointer', fontFamily: 'inherit',
                                            transition: 'all 0.2s ease'
                                        }}>{c}</button>
                                ))}
                            </div>
                        </div>
                        <div className="form-group">
                            <label className="form-label">内容</label>
                            <textarea className="form-input" rows={6} value={newContent} onChange={e => setNewContent(e.target.value)} placeholder="输入笔记内容..." style={{ resize: 'vertical', minHeight: 140 }} />
                        </div>
                        <button className="btn btn-primary" onClick={createNote}>创建笔记</button>
                    </div>
                </div>
            )}
        </div>
    )
}
