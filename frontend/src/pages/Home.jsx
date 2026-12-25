import { useReminders } from '../schedules/useReminders'
import { useBriefNotes } from '../notes/queries'
import { useNavigate } from 'react-router-dom'
import { getUser } from '../api'
import VoiceNote from '../voice/VoiceNote'

export default function Home() {
    const {data,refetch:loadRecent,error:recentError} = useBriefNotes({limit:3})
    const recentNotes = data?.data ?? []
    const navigate = useNavigate()
    const user = getUser()
    const checkReminders = useReminders()

    function refreshAfterSave() {
        loadRecent()
        checkReminders()
    }

    return (
        <div className="home-page">
            <p className="home-greeting">你好，{user?.nickname || user?.username || '用户'} 👋</p>
            <h1 className="home-title">QuickNote 速记通</h1>

            <VoiceNote onSaved={refreshAfterSave} />

            {recentError && <button className="btn btn-outline" onClick={()=>loadRecent()}>最近笔记加载失败，重试</button>}
            {recentNotes.length > 0 && (
                <div className="home-recent">
                    <h3 className="home-recent-title">最近笔记</h3>
                    {recentNotes.map(note => (
                        <div key={note.id} className="note-card" onClick={() => navigate(`/notes/${note.id}`)}>
                            <div className="note-card-title">{note.title || '无标题'}</div>
                            <div className="note-card-summary">{note.content?.substring(0, 60)}</div>
                            <div className="note-card-footer">
                                <div className="note-card-tags">
                                    <span className="tag-badge">{note.category}</span>
                                    {note.is_voice ? <span className="tag-badge" style={{ background: '#fef3c7', color: '#d97706' }}>🎤 语音</span> : null}
                                </div>
                                <span className="note-card-time">{new Date(note.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
