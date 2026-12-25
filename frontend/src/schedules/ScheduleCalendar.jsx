export default function ScheduleCalendar({ currentMonth, setCurrentMonth, selectedDate, setSelectedDate, schedules }) {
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

    return (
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
    )
}
