import { useBriefNotes } from '../notes/queries'
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'
import BackupMenu from '../notes/BackupMenu'
import SortDropdown from '../notes/SortDropdown'
import CreateNote from '../notes/CreateNote'

const editableCategories = ['未分类', '工作', '学习', '生活', '灵感', '待办']
const categories = ['全部', ...editableCategories]

export default function Notes() {
    const [keyword,setKeyword] = useState('')
    const [page, setPage] = useState(0)
    const [pinError, setFailure] = useState('')
    const [typing, setTyping] = useState(false)
    const [search, setSearch] = useState('')
    const [category, setCategory] = useState('全部')
    const [sortBy, setSortBy] = useState(() => localStorage.getItem('notes_sort') || 'updated_desc')
    const navigate = useNavigate()

    useEffect(() => { localStorage.setItem('notes_sort', sortBy) }, [sortBy])
    useEffect(() => {
        if (typing) return
        const timer = setTimeout(()=>setKeyword(search),search ? 250 : 0)
        return () => clearTimeout(timer)
    },[search,typing])
    const {data,isPending:pending,error,refetch} = useBriefNotes(
        {sort:sortBy,category,search:keyword,limit:30,offset:page*30}, !typing && search===keyword)
    const notes = data?.data ?? []
    const more = data?.hasMore
    const failure = pinError || error?.message

    async function togglePin(e, note) {
        e.stopPropagation()
        try {
            const res = await api.put(`/notes/${note.id}`, { is_pinned: !note.is_pinned, revision:note.revision })
            if (res.code === 200) refetch()
        } catch (error) { setFailure(error.message) }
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
                    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>本页 {notes.length} 条</span>
                    <BackupMenu />
                </div>
            </div>

            <div className="search-bar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input placeholder="搜索笔记..." value={search} onCompositionStart={()=>setTyping(true)} onCompositionEnd={()=>setTyping(false)} onChange={e => {setPage(0);setSearch(e.target.value)}} />
            </div>

            <div className="notes-toolbar">
                <SortDropdown value={sortBy} onChange={v=>{setPage(0);setSortBy(v)}} />
            </div>

            <div className="filter-tags">
                {categories.map(c => (
                    <button key={c} className={`filter-tag ${category === c ? 'active' : ''}`}
                        onClick={() => {setPage(0);setCategory(c)}}>{c}</button>
                ))}
            </div>

            {failure ? <div role="alert">{failure}<button onClick={()=>{setFailure('');refetch()}}>重试</button></div> :
             pending ? <p role="status">正在加载…</p> : notes.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-state-icon">📝</div>
                    <div className="empty-state-text">暂无笔记，点击 + 创建</div>
                </div>
            ) : (
                notes.map(note => (
                    <div
                        key={note.id}
                        tabIndex={0}
                        onKeyDown={e=>{if(e.key === 'Enter' && e.currentTarget === e.target) navigate('/notes/'+note.id)}}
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

            {(page > 0 || more) && <nav aria-label="笔记分页">
                <button className="btn btn-outline" disabled={pending || page===0} onClick={()=>setPage(page-1)}>上一页</button>
                第 {page+1} 页
                <button className="btn btn-outline" disabled={pending || !more} onClick={()=>setPage(page+1)}>下一页</button>
            </nav>}
            <CreateNote categories={editableCategories} />
        </div>
    )
}
