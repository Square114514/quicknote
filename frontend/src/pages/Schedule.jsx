import { useState, useEffect, useRef, useMemo } from 'react'
import api from '../api'
import ShareModal from '../components/ShareModal'
import {
    defaultDateTimeForSelected,
    defaultEndDateForStart,
    expandScheduleOccurrences,
    formatDateFromDate,
    getRepeatLabel,
    toInputDateTime,
} from '../utils/scheduleUtils'

let Capacitor = null
try { Capacitor = window.Capacitor } catch { }
const isNative = Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()

export default function Schedule() {
    const [schedules, setSchedules] = useState([])
    const [selectedDate, setSelectedDate] = useState(new Date())
    const [currentMonth, setCurrentMonth] = useState(new Date())
    const [showAdd, setShowAdd] = useState(false)
    const [newTitle, setNewTitle] = useState('')
    const [newTime, setNewTime] = useState('')
    const [newStartDate, setNewStartDate] = useState('')
    const [newEndDate, setNewEndDate] = useState('')
    const [newTimeOnly, setNewTimeOnly] = useState('09:00')
    const [newRepeatType, setNewRepeatType] = useState('none')
    const [newWeekdays, setNewWeekdays] = useState([])
    const [creating, setCreating] = useState(false)
    const [reminders, setReminders] = useState([])
    const [showReminders, setShowReminders] = useState(true)
    const reminderTimer = useRef(null)
    const notifReadyRef = useRef(false)

    // 编辑日程状态
    const [editingSchedule, setEditingSchedule] = useState(null)
    const [editTitle, setEditTitle] = useState('')
    const [editTime, setEditTime] = useState('')
    const [editRemindAt, setEditRemindAt] = useState('')
    const [editRepeatType, setEditRepeatType] = useState('none')
    const [editRepeatWeekday, setEditRepeatWeekday] = useState('')
    const [shareSchedule, setShareSchedule] = useState(null)

    useEffect(() => {
        loadSchedules()
        checkReminders()
        initLocalNotifications()
        // 每5分钟检查一次提醒
        reminderTimer.current = setInterval(checkReminders, 5 * 60 * 1000)
        return () => clearInterval(reminderTimer.current)
    }, [])

    async function initLocalNotifications() {
        if (!isNative) return
        const LocalNotifications = Capacitor?.Plugins?.LocalNotifications
        if (!LocalNotifications) return
        try {
            const perm = await LocalNotifications.requestPermissions()
            notifReadyRef.current = perm?.display === 'granted' || perm?.display === true
        } catch {
            notifReadyRef.current = false
        }
    }

    async function loadSchedules() {
        try {
            const res = await api.get('/schedules')
            if (res.code === 200) setSchedules(res.data)
        } catch { }
    }

    async function checkReminders() {
        try {
            const res = await api.get('/ai/reminders')
            if (res.code === 200) {
                const list = Array.isArray(res.data) ? res.data : []
                setReminders(list)
                // 原生端：尽量预约本地通知（插件不存在则自动降级为仅页面横幅）
                tryScheduleLocalNotifications(list)
                processTriggeredReminders(list)
            }
        } catch { }
    }

    async function processTriggeredReminders(list) {
        const now = Date.now()
        const cache = getRollForwardMap()
        const nextCache = { ...cache }
        for (const item of list || []) {
            const effective = getReminderTime(item)
            if (!effective) continue
            const when = new Date(effective).getTime()
            if (!Number.isFinite(when)) continue
            // 仅处理“已到提醒时间且在 5 分钟窗口内”的记录
            if (when > now || now - when > 5 * 60 * 1000) continue
            const marker = `${item.id}_${effective}`
            if (nextCache[item.id] === marker) continue
            const nextAt = calcNextRemindAt(item)
            if (!nextAt) {
                nextCache[item.id] = marker
                continue
            }
            try {
                await api.put(`/schedules/${item.id}`, { remind_at: nextAt })
                nextCache[item.id] = marker
            } catch { }
        }
        setRollForwardMap(nextCache)
    }

    function getReminderTime(r) {
        return r?.effective_time || r?.remind_at || r?.start_time || null
    }

    function openAddModal() {
        const start = formatDateFromDate(selectedDate)
        const defaultDt = defaultDateTimeForSelected(selectedDate)
        setNewTitle('')
        setNewTime(defaultDt)
        setNewStartDate(start)
        setNewEndDate(defaultEndDateForStart(start))
        setNewTimeOnly(defaultDt ? defaultDt.slice(11, 16) : '09:00')
        setNewRepeatType('none')
        setNewWeekdays([])
        setShowAdd(true)
    }

    function closeAddModal() {
        setShowAdd(false)
        setCreating(false)
    }

    function toggleNewWeekday(idx) {
        const key = String(idx)
        setNewWeekdays((prev) =>
            prev.includes(key) ? prev.filter((d) => d !== key) : [...prev, key]
        )
    }

    const expandPreview = useMemo(
        () =>
            expandScheduleOccurrences({
                title: newTitle,
                repeatType: newRepeatType,
                startDate: newStartDate,
                endDate: newEndDate,
                timeOnly: newTimeOnly,
                weekdays: newWeekdays.map(Number),
                startDateTime: newTime,
            }),
        [newTitle, newRepeatType, newStartDate, newEndDate, newTimeOnly, newWeekdays, newTime]
    )

    function getRollForwardMap() {
        try {
            return JSON.parse(localStorage.getItem('rollforward_map') || '{}') || {}
        } catch {
            return {}
        }
    }

    function setRollForwardMap(map) {
        try { localStorage.setItem('rollforward_map', JSON.stringify(map || {})) } catch { }
    }

    function calcNextRemindAt(schedule) {
        const base = getReminderTime(schedule)
        if (!base) return null
        const d = new Date(base)
        if (Number.isNaN(d.getTime())) return null
        if (schedule.repeat_type === 'daily') {
            d.setDate(d.getDate() + 1)
            return d.toISOString()
        }
        if (schedule.repeat_type === 'weekly') {
            const targetWeekday = Number(schedule.repeat_weekday)
            const currentWeekday = d.getDay()
            let delta = (targetWeekday - currentWeekday + 7) % 7
            if (delta === 0) delta = 7
            d.setDate(d.getDate() + delta)
            return d.toISOString()
        }
        return null
    }

    function loadScheduledMap() {
        try {
            return JSON.parse(localStorage.getItem('scheduled_local_notifs') || '{}') || {}
        } catch {
            return {}
        }
    }

    function saveScheduledMap(map) {
        try { localStorage.setItem('scheduled_local_notifs', JSON.stringify(map || {})) } catch { }
    }

    async function tryScheduleLocalNotifications(list) {
        if (!isNative) return
        const LocalNotifications = Capacitor?.Plugins?.LocalNotifications
        if (!LocalNotifications) return
        if (!notifReadyRef.current) return

        const scheduled = loadScheduledMap()
        const now = Date.now()

        const notifs = []
        for (const r of list || []) {
            const t = getReminderTime(r)
            if (!t) continue
            const when = new Date(t).getTime()
            if (!Number.isFinite(when) || when <= now + 5000) continue

            const key = String(r.id)
            if (scheduled[key]) continue

            const id = 100000 + Number(r.id || 0)
            notifs.push({
                id,
                title: '🔔 提醒',
                body: r.title || '日程提醒',
                schedule: { at: new Date(when) }
            })
            scheduled[key] = when
        }

        if (notifs.length === 0) return
        try {
            await LocalNotifications.schedule({ notifications: notifs })
            saveScheduledMap(scheduled)
        } catch { }
    }

    async function createSchedule() {
        if (expandPreview.error || expandPreview.count === 0) {
            alert(expandPreview.error || '请完善日程信息')
            return
        }
        setCreating(true)
        try {
            const res = await api.post('/schedules/batch', { items: expandPreview.items })
            if (res.code === 200) {
                closeAddModal()
                await loadSchedules()
                checkReminders()
                alert(res.message || `已创建 ${res.data?.count ?? expandPreview.count} 条日程`)
            } else {
                alert(res.message || '创建失败')
            }
        } catch {
            alert('网络错误，请重试')
        }
        setCreating(false)
    }

    async function toggleStatus(s) {
        try {
            await api.put(`/schedules/${s.id}`, { status: s.status === 'done' ? 'pending' : 'done' })
            loadSchedules()
            checkReminders()
        } catch { }
    }

    async function deleteSchedule(id) {
        try {
            await api.delete(`/schedules/${id}`)
            loadSchedules()
        } catch { }
    }

    // 打开编辑弹窗
    function openEdit(s) {
        setEditingSchedule(s)
        setEditTitle(s.title)
        setEditTime(toInputDateTime(s.start_time))
        setEditRemindAt(toInputDateTime(s.remind_at || s.start_time))
        setEditRepeatType(s.repeat_type || 'none')
        setEditRepeatWeekday(
            s.repeat_type === 'weekly' && s.repeat_weekday !== null && s.repeat_weekday !== undefined
                ? String(s.repeat_weekday)
                : ''
        )
    }

    // 保存编辑
    async function saveEdit() {
        if (!editingSchedule || !editTitle) return
        if (editRepeatType === 'weekly' && editRepeatWeekday === '') return
        try {
            await api.put(`/schedules/${editingSchedule.id}`, {
                title: editTitle,
                start_time: editTime || null,
                remind_at: editRemindAt || editTime || null,
                repeat_type: editRepeatType,
                repeat_weekday: editRepeatType === 'weekly' ? Number(editRepeatWeekday) : null
            })
            setEditingSchedule(null)
            setEditTitle('')
            setEditTime('')
            setEditRemindAt('')
            setEditRepeatType('none')
            setEditRepeatWeekday('')
            loadSchedules()
        } catch { }
    }

    // 跳转到今天
    function goToToday() {
        const today = new Date()
        setCurrentMonth(new Date(today.getFullYear(), today.getMonth()))
        setSelectedDate(today)
    }

    function getTimeRemaining(startTime) {
        if (!startTime) return '即将开始'
        const now = new Date()
        const target = new Date(startTime)
        if (Number.isNaN(target.getTime())) return '即将开始'
        const diff = target - now
        if (diff < 0) return '已开始'
        const hours = Math.floor(diff / 3600000)
        const mins = Math.floor((diff % 3600000) / 60000)
        if (hours > 0) return `${hours}小时${mins}分钟后`
        return `${mins}分钟后`
    }

    // 日历
    const year = currentMonth.getFullYear()
    const month = currentMonth.getMonth()
    const firstDay = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const daysInPrevMonth = new Date(year, month, 0).getDate()
    const today = new Date()
    const dayLabels = ['日', '一', '二', '三', '四', '五', '六']

    const calendarDays = []
    for (let i = firstDay - 1; i >= 0; i--) calendarDays.push({ day: daysInPrevMonth - i, other: true })
    for (let i = 1; i <= daysInMonth; i++) calendarDays.push({ day: i, other: false })
    const remaining = 42 - calendarDays.length
    for (let i = 1; i <= remaining; i++) calendarDays.push({ day: i, other: true })

    function isToday(day) {
        return !day.other && day.day === today.getDate() && month === today.getMonth() && year === today.getFullYear()
    }
    function isSelected(day) {
        return !day.other && day.day === selectedDate.getDate() && month === selectedDate.getMonth() && year === selectedDate.getFullYear()
    }
    function hasSchedule(day) {
        if (day.other) return false
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`
        return schedules.some(s => s.start_time && s.start_time.startsWith(dateStr))
    }

    const selDateStr = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`
    const daySchedules = schedules.filter(s => s.start_time && s.start_time.startsWith(selDateStr))
    const noDateSchedules = schedules.filter(s => !s.start_time)

    // 渲染单个日程项
    function renderScheduleItem(s) {
        return (
            <div key={s.id} className="schedule-item">
                <div className={`schedule-check ${s.status === 'done' ? 'done' : ''}`} onClick={() => toggleStatus(s)}>
                    {s.status === 'done' ? '✓' : ''}
                </div>
                <div className="schedule-info" onClick={() => openEdit(s)} style={{ cursor: 'pointer' }}>
                    <div className={`schedule-title ${s.status === 'done' ? 'done' : ''}`}>{s.title}</div>
                    <div className="schedule-time" style={{ display: 'flex', gap: 8 }}>
                        {s.start_time ? (s.start_time.substring(11, 16) || '全天') : '未设置时间'}
                        <span style={{ color: 'var(--text-secondary)' }}>{getRepeatLabel(s)}</span>
                    </div>
                </div>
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
                    <button className="btn btn-sm btn-outline" onClick={openAddModal}>+ 新建</button>
                </div>
            </div>

            <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 16, marginBottom: 16, border: '1px solid var(--border-color)' }}>
                <div className="calendar-header">
                    <button type="button" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: 'var(--text-primary)' }} onClick={() => setCurrentMonth(new Date(year, month - 1))}>◀</button>
                    <span className="calendar-month">{year}年{month + 1}月</span>
                    <button type="button" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: 'var(--text-primary)' }} onClick={() => setCurrentMonth(new Date(year, month + 1))}>▶</button>
                </div>
                <div className="calendar-grid">
                    {dayLabels.map(d => <div key={d} className="calendar-day-label">{d}</div>)}
                    {calendarDays.map((d, i) => (
                        <div key={i}
                            className={`calendar-day ${d.other ? 'other-month' : ''} ${isToday(d) ? 'today' : ''} ${isSelected(d) ? 'selected' : ''}`}
                            onClick={() => !d.other && setSelectedDate(new Date(year, month, d.day))}
                        >
                            {d.day}
                            {hasSchedule(d) && <div className="dot" />}
                        </div>
                    ))}
                </div>
            </div>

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

            {/* 新建日程弹窗 */}
            {showAdd && (
                <div className="modal-overlay" onClick={closeAddModal}>
                    <div className="modal-box schedule-add-modal" onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <h3 className="modal-title" style={{ margin: 0 }}>新建日程</h3>
                            <button className="modal-close" onClick={closeAddModal}>×</button>
                        </div>
                        <div className="form-group">
                            <label className="form-label">标题</label>
                            <input className="form-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="日程标题" />
                        </div>
                        <div className="form-group">
                            <label className="form-label">重复</label>
                            <div className="repeat-group">
                                {[
                                    { value: 'none', label: '一次性' },
                                    { value: 'daily', label: '每日' },
                                    { value: 'weekly', label: '每周' }
                                ].map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        className={`repeat-pill ${newRepeatType === opt.value ? 'is-active' : ''}`}
                                        onClick={() => {
                                            setNewRepeatType(opt.value)
                                            if (opt.value !== 'weekly') setNewWeekdays([])
                                        }}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {newRepeatType === 'none' ? (
                            <div className="form-group">
                                <label className="form-label">日期与时间</label>
                                <input className="form-input" type="datetime-local" value={newTime} onChange={e => setNewTime(e.target.value)} />
                            </div>
                        ) : (
                            <>
                                <div className="form-group">
                                    <label className="form-label">每日时刻</label>
                                    <input className="form-input" type="time" value={newTimeOnly} onChange={e => setNewTimeOnly(e.target.value)} />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">日期范围</label>
                                    <div className="schedule-date-range-row">
                                        <input
                                            className="form-input"
                                            type="date"
                                            value={newStartDate}
                                            onChange={e => {
                                                const v = e.target.value
                                                setNewStartDate(v)
                                                if (newEndDate && v > newEndDate) setNewEndDate(v)
                                            }}
                                        />
                                        <span className="schedule-date-range-sep">至</span>
                                        <input
                                            className="form-input"
                                            type="date"
                                            value={newEndDate}
                                            min={newStartDate || undefined}
                                            onChange={e => setNewEndDate(e.target.value)}
                                        />
                                    </div>
                                </div>
                            </>
                        )}
                        {newRepeatType === 'weekly' && (
                            <div className="form-group">
                                <label className="form-label">重复星期（可多选）</label>
                                <div className="repeat-group">
                                    {['日', '一', '二', '三', '四', '五', '六'].map((d, idx) => (
                                        <button
                                            key={d}
                                            type="button"
                                            className={`repeat-pill ${newWeekdays.includes(String(idx)) ? 'is-active' : ''}`}
                                            onClick={() => toggleNewWeekday(idx)}
                                        >
                                            周{d}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <p className={`schedule-expand-preview ${expandPreview.error ? 'is-error' : ''}`}>
                            {expandPreview.error
                                ? expandPreview.error
                                : expandPreview.count > 0
                                    ? `将创建 ${expandPreview.count} 条日程（提醒默认在开始前 30 分钟）`
                                    : '请填写标题与日期'}
                        </p>
                        {newRepeatType !== 'none' && (
                            <p className="schedule-expand-hint">
                                批量生成后每条为独立日程；若要修改整组请删除后重新创建。
                            </p>
                        )}
                        <button
                            className="btn btn-primary"
                            onClick={createSchedule}
                            disabled={
                                creating
                                || !newTitle.trim()
                                || Boolean(expandPreview.error)
                                || expandPreview.count === 0
                            }
                        >
                            {creating
                                ? '创建中…'
                                : expandPreview.count > 0
                                    ? `创建 ${expandPreview.count} 条日程`
                                    : '创建'}
                        </button>
                    </div>
                </div>
            )}

            {/* 编辑日程弹窗 */}
            {editingSchedule && (
                <div className="modal-overlay" onClick={() => setEditingSchedule(null)}>
                    <div className="modal-box" onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <h3 className="modal-title" style={{ margin: 0 }}>编辑日程</h3>
                            <button className="modal-close" onClick={() => setEditingSchedule(null)}>×</button>
                        </div>
                        <div className="form-group">
                            <label className="form-label">标题</label>
                            <input className="form-input" value={editTitle} onChange={e => setEditTitle(e.target.value)} placeholder="日程标题" />
                        </div>
                        <div className="form-group">
                            <label className="form-label">时间</label>
                            <input className="form-input" type="datetime-local" value={editTime} onChange={e => setEditTime(e.target.value)} />
                        </div>
                        <div className="form-group">
                            <label className="form-label">提醒时间</label>
                            <input className="form-input" type="datetime-local" value={editRemindAt} onChange={e => setEditRemindAt(e.target.value)} />
                        </div>
                        <div className="form-group">
                            <label className="form-label">重复</label>
                            <div className="repeat-group">
                                {[
                                    { value: 'none', label: '一次性' },
                                    { value: 'daily', label: '每日' },
                                    { value: 'weekly', label: '每周' }
                                ].map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        className={`repeat-pill ${editRepeatType === opt.value ? 'is-active' : ''}`}
                                        onClick={() => {
                                            setEditRepeatType(opt.value)
                                            if (opt.value !== 'weekly') setEditRepeatWeekday('')
                                        }}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {editRepeatType === 'weekly' && (
                            <div className="form-group">
                                <label className="form-label">每周提醒日</label>
                                <div className="repeat-group">
                                    {['日', '一', '二', '三', '四', '五', '六'].map((d, idx) => (
                                        <button
                                            key={d}
                                            type="button"
                                            className={`repeat-pill ${editRepeatWeekday === String(idx) ? 'is-active' : ''}`}
                                            onClick={() => setEditRepeatWeekday(String(idx))}
                                        >
                                            周{d}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <button
                            type="button"
                            className="btn btn-outline"
                            style={{ width: '100%', marginBottom: 10 }}
                            onClick={() => {
                                setShareSchedule(editingSchedule)
                                setEditingSchedule(null)
                            }}
                        >
                            🔗 分享此日程
                        </button>
                        <button
                            className="btn btn-primary"
                            onClick={saveEdit}
                            disabled={editRepeatType === 'weekly' && editRepeatWeekday === ''}
                        >
                            保存修改
                        </button>
                    </div>
                </div>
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
