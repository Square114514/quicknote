import { useState } from 'react'
import { RepeatOptions, WeekdayOptions } from './RepeatOptions'
import { toInputDateTime } from '../utils/scheduleUtils'
import api from '../api'

export default function EditSchedule({ schedule, onClose, onSaved, onShare }) {
    const [editTitle, setEditTitle] = useState(schedule.title)
    const [editTime, setEditTime] = useState(() => toInputDateTime(schedule.start_time))
    const [editRemindAt, setEditRemindAt] = useState(() => toInputDateTime(schedule.remind_at || schedule.start_time))
    const [editRepeatType, setEditRepeatType] = useState(schedule.repeat_type || 'none')
    const [editRepeatWeekday, setEditRepeatWeekday] = useState(
        schedule.repeat_type === 'weekly' ? String(schedule.repeat_weekday ?? '') : ''
    )

    async function saveEdit() {
        if (!editTitle) return
        if (editRepeatType === 'weekly' && editRepeatWeekday === '') return
        try {
            await api.put(`/schedules/${schedule.id}`, {
                title: editTitle,
                start_time: editTime || null,
                remind_at: editRemindAt || editTime || null,
                repeat_type: editRepeatType,
                repeat_weekday: editRepeatType === 'weekly' ? Number(editRepeatWeekday) : null
            })
            onClose()
            onSaved()
        } catch {
            alert('修改失败，请重试')
        }
    }

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-box" onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <h3 className="modal-title" style={{ margin: 0 }}>编辑日程</h3>
                    <button className="modal-close" onClick={onClose}>×</button>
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
                <RepeatOptions value={editRepeatType} onChange={value => {
                    setEditRepeatType(value)
                    if (value !== 'weekly') setEditRepeatWeekday('')
                }} />
                {editRepeatType === 'weekly' && (
                    <WeekdayOptions label="每周提醒日" selected={[editRepeatWeekday]} onSelect={setEditRepeatWeekday} />
                )}
                <button
                    type="button"
                    className="btn btn-outline"
                    style={{ width: '100%', marginBottom: 10 }}
                    onClick={() => {
                        onShare(schedule)
                        onClose()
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
    )
}
