import { useReminders } from '../schedules/useReminders'
import { useState, useEffect } from 'react'
import api from '../api'
import ShareModal from '../components/ShareModal'
import { formatDateFromDate, getRepeatLabel } from '../utils/scheduleUtils'
import CreateSchedule from '../schedules/CreateSchedule'
import EditSchedule from '../schedules/EditSchedule'
import ScheduleCalendar from '../schedules/ScheduleCalendar'

export default function Schedule() {
    const [schedules, setSchedules] = useState([])
    const [selectedDate, setSelectedDate] = useState(new Date())
    const [currentMonth, setCurrentMonth] = useState(new Date())
    const [showAdd, setShowAdd] = useState(false)
    const checkReminders = useReminders()
    const [editingSchedule, setEditingSchedule] = useState(null)
    const [shareSchedule, setShareSchedule] = useState(null)

    useEffect(() => { loadSchedules() }, [])

    async function loadSchedules() {
        try {
            const res = await api.get('/schedules')
            if (res.code === 200) setSchedules(res.data)
        } catch { /* 保留当前状态 */ }
    }

    async function refreshAfterCreate() {
        await loadSchedules()
        checkReminders()
    }

    async function toggleStatus(s) {
        try {
            await api.put(`/schedules/${s.id}`, { status: s.status === 'done' ? 'pending' : 'done' })
            loadSchedules()
            checkReminders()
        } catch { /* 保留当前状态 */ }
    }

    async function deleteSchedule(id) {
        try {
            await api.delete(`/schedules/${id}`)
            loadSchedules()
        } catch { /* 保留当前状态 */ }
    }

    // 跳转到今天
    function goToToday() {
        const today = new Date()
        setCurrentMonth(new Date(today.getFullYear(), today.getMonth()))
        setSelectedDate(today)
    }

    const selDateStr = formatDateFromDate(selectedDate)
    const daySchedules = schedules.filter(s => s.start_time && s.start_time.startsWith(selDateStr))
    const noDateSchedules = schedules.filter(s => !s.start_time)

    // 渲染单个日程项
    function renderScheduleItem(s) {
        return (
            <div key={s.id} className="schedule-item">
                <div className={`schedule-check ${s.status === 'done' ? 'done' : ''}`} onClick={() => toggleStatus(s)}>
                    {s.status === 'done' ? '✓' : ''}
                </div>
                <div className="schedule-info" onClick={() => setEditingSchedule(s)} style={{ cursor: 'pointer' }}>
                    <div className={`schedule-title ${s.status === 'done' ? 'done' : ''}`}>{s.title}</div>
                    <div className="schedule-time" style={{ display: 'flex', gap: 8 }}>
                        {s.start_time ? (s.start_time.substring(11, 16) || '全天') : '未设置时间'}
                        <span style={{ color: 'var(--text-secondary)' }}>{getRepeatLabel(s)}</span>
                    </div>
                </div>
                {s.note_id && <a href={'#/notes/'+s.note_id}>原笔记</a>}
                {s.source === 'ai_extract' && <span className="schedule-source-badge">AI</span>}
                <button
                    type="button"
                    className="schedule-share-btn"
                    title="分享"
                    onClick={(e) => { e.stopPropagation(); setShareSchedule(s) }}
                >
                    🔗
                </button>
                <button className="schedule-delete" onClick={() => deleteSchedule(s.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
                        <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                    </svg>
                </button>
            </div>
        )
    }

    return (
        <div className="schedule-page">
            <div className="page-header-bar">
                <h1 className="page-title-text">日程管理</h1>
                <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-sm btn-today" onClick={goToToday}>今天</button>
                    <button className="btn btn-sm btn-outline" onClick={() => setShowAdd(true)}>+ 新建</button>
                </div>
            </div>

            <ScheduleCalendar
                currentMonth={currentMonth}
                setCurrentMonth={setCurrentMonth}
                selectedDate={selectedDate}
                setSelectedDate={setSelectedDate}
                schedules={schedules}
            />

            <h3 className="schedule-list-title">{selDateStr} 的日程</h3>
            {daySchedules.length === 0 && noDateSchedules.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-state-icon">📅</div>
                    <div className="empty-state-text">暂无日程</div>
                </div>
            ) : (
                <>
                    {daySchedules.map(s => renderScheduleItem(s))}
                    {noDateSchedules.length > 0 && (
                        <>
                            <h3 className="schedule-list-title" style={{ marginTop: 16 }}>未安排时间</h3>
                            {noDateSchedules.map(s => renderScheduleItem(s))}
                        </>
                    )}
                </>
            )}

            {showAdd && (
                <CreateSchedule
                    selectedDate={selectedDate}
                    onClose={() => setShowAdd(false)}
                    onCreated={refreshAfterCreate}
                />
            )}
            {editingSchedule && (
                <EditSchedule
                    schedule={editingSchedule}
                    onClose={() => setEditingSchedule(null)}
                    onSaved={loadSchedules}
                    onShare={setShareSchedule}
                />
            )}
            {shareSchedule && (
                <ShareModal
                    type="schedule"
                    resourceId={shareSchedule.id}
                    title={shareSchedule.title}
                    onClose={() => setShareSchedule(null)}
                />
            )}
        </div>
    )
}
