import { useMemo, useState } from 'react'
import { RepeatOptions, WeekdayOptions } from './RepeatOptions'
import api from '../api'
import {
    defaultDateTimeForSelected,
    defaultEndDateForStart,
    expandScheduleOccurrences,
    formatDateFromDate,
} from '../utils/scheduleUtils'

export default function CreateSchedule({ selectedDate, onClose, onCreated }) {
    const [newTime, setNewTime] = useState(() => defaultDateTimeForSelected(selectedDate))
    const [newStartDate, setNewStartDate] = useState(() => formatDateFromDate(selectedDate))
    const [newEndDate, setNewEndDate] = useState(() => defaultEndDateForStart(newStartDate))
    const [newTimeOnly, setNewTimeOnly] = useState(newTime ? newTime.slice(11, 16) : '09:00')
    const [newTitle, setNewTitle] = useState('')
    const [newRepeatType, setNewRepeatType] = useState('none')
    const [newWeekdays, setNewWeekdays] = useState([])
    const [creating, setCreating] = useState(false)

    function toggleNewWeekday(key) {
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

    async function createSchedule() {
        if (expandPreview.error || expandPreview.count === 0) {
            alert(expandPreview.error || '请完善日程信息')
            return
        }
        setCreating(true)
        try {
            const res = await api.post('/schedules/batch', { items: expandPreview.items })
            if (res.code === 200) {
                onClose()
                await onCreated()
                alert(res.message || `已创建 ${res.data?.count ?? expandPreview.count} 条日程`)
            } else {
                alert(res.message || '创建失败')
            }
        } catch {
            alert('网络错误，请重试')
        }
        setCreating(false)
    }

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-box schedule-add-modal" onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <h3 className="modal-title" style={{ margin: 0 }}>新建日程</h3>
                    <button className="modal-close" onClick={onClose}>×</button>
                </div>
                <div className="form-group">
                    <label className="form-label">标题</label>
                    <input className="form-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="日程标题" />
                </div>
                <RepeatOptions value={newRepeatType} onChange={value => {
                    setNewRepeatType(value)
                    if (value !== 'weekly') setNewWeekdays([])
                }} />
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
                    <WeekdayOptions label="重复星期（可多选）" selected={newWeekdays} onSelect={toggleNewWeekday} />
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
    )
}
