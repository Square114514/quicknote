/** 从日程解析用于日历定位的日期 */
export function parseScheduleDate(schedule) {
    const raw = schedule?.start_time || schedule?.remind_at
    if (!raw) return null
    const d = new Date(raw)
    return Number.isNaN(d.getTime()) ? null : d
}

/** datetime-local 字符串 */
export function toInputDateTime(value) {
    if (!value) return ''
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return ''
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 基于选中日期生成默认时间（09:00 或下一整点） */
export function defaultDateTimeForSelected(selectedDate) {
    const base = selectedDate instanceof Date ? new Date(selectedDate) : new Date()
    const now = new Date()
    const isToday =
        base.getFullYear() === now.getFullYear() &&
        base.getMonth() === now.getMonth() &&
        base.getDate() === now.getDate()

    if (isToday && now.getHours() < 23) {
        const next = new Date(now)
        next.setMinutes(0, 0, 0)
        next.setHours(next.getHours() + 1)
        if (next.getDate() !== now.getDate()) {
            next.setHours(23, 0, 0, 0)
        }
        return toInputDateTime(next)
    }

    base.setHours(9, 0, 0, 0)
    return toInputDateTime(base)
}

export function getRepeatLabel(s) {
    if (s.repeat_type === 'daily') return '每日'
    if (s.repeat_type === 'weekly') {
        const labels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
        const day = Number(s.repeat_weekday)
        return `每周${labels[Number.isInteger(day) ? day : 0]}`
    }
    return '一次性'
}

/** 日程是否落在某日（start_time 或 remind_at） */
export function scheduleOnDate(schedule, dateStr) {
    if (!dateStr) return false
    const st = schedule.start_time
    const rm = schedule.remind_at
    return Boolean((st && st.startsWith(dateStr)) || (rm && rm.startsWith(dateStr)))
}

export const MAX_BATCH_OCCURRENCES = 100;
export const MAX_BATCH_SPAN_DAYS = 90;
export const REMIND_MINUTES_BEFORE = 30;

function parseYmd(str) {
    if (!str) return null;
    const m = String(str).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

function formatYmd(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseHm(timeOnly) {
    const m = String(timeOnly || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return { hours: 9, minutes: 0 };
    return { hours: Number(m[1]), minutes: Number(m[2]) };
}

/** 根据开始时间计算默认提醒时间（开始前 30 分钟） */
export function computeDefaultRemindAt(startTime) {
    const raw = String(startTime || '').trim().replace('T', ' ');
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return null;
    const d = new Date(
        Number(m[1]), Number(m[2]) - 1, Number(m[3]),
        Number(m[4]), Number(m[5]), 0, 0
    );
    if (Number.isNaN(d.getTime())) return null;
    d.setMinutes(d.getMinutes() - REMIND_MINUTES_BEFORE);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysBetweenInclusive(start, end) {
    const ms = end.getTime() - start.getTime();
    return Math.floor(ms / 86400000) + 1;
}

function buildOccurrence(title, date, timeOnly) {
    const { hours, minutes } = parseHm(timeOnly);
    const pad = (n) => String(n).padStart(2, '0');
    const start_time = `${date} ${pad(hours)}:${pad(minutes)}`;
    return {
        title,
        start_time,
        remind_at: computeDefaultRemindAt(start_time),
        repeat_type: 'none',
        source: 'manual',
    };
}

/**
 * 将新建表单展开为多条一次性日程（每日/每周按起止日期生成全部实例）
 * @returns {{ items: object[], count: number, error?: string }}
 */
export function expandScheduleOccurrences({
    title,
    repeatType = 'none',
    startDate,
    endDate,
    timeOnly = '09:00',
    weekdays = [],
    startDateTime = '',
}) {
    const trimmedTitle = String(title || '').trim();
    if (!trimmedTitle) {
        return { items: [], count: 0, error: '标题不能为空' };
    }

    if (repeatType === 'none') {
        const raw = String(startDateTime || '').trim().replace('T', ' ');
        const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
        if (!m) {
            return { items: [], count: 0, error: '请设置日程时间' };
        }
        const start_time = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
        const item = {
            title: trimmedTitle,
            start_time,
            remind_at: computeDefaultRemindAt(start_time),
            repeat_type: 'none',
            source: 'manual',
        };
        return { items: [item], count: 1 };
    }

    const start = parseYmd(startDate);
    const end = parseYmd(endDate);
    if (!start || !end) {
        return { items: [], count: 0, error: '请设置开始与结束日期' };
    }
    if (end < start) {
        return { items: [], count: 0, error: '结束日期不能早于开始日期' };
    }
    const spanDays = daysBetweenInclusive(start, end);
    if (spanDays > MAX_BATCH_SPAN_DAYS) {
        return { items: [], count: 0, error: `日期跨度不能超过 ${MAX_BATCH_SPAN_DAYS} 天` };
    }

    const items = [];
    const weekdaySet = new Set(
        (Array.isArray(weekdays) ? weekdays : [])
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    );

    if (repeatType === 'weekly' && weekdaySet.size === 0) {
        return { items: [], count: 0, error: '请至少选择一个星期' };
    }

    const cursor = new Date(start);
    while (cursor <= end) {
        const dateStr = formatYmd(cursor);
        if (repeatType === 'daily') {
            items.push(buildOccurrence(trimmedTitle, dateStr, timeOnly));
        } else if (repeatType === 'weekly' && weekdaySet.has(cursor.getDay())) {
            items.push(buildOccurrence(trimmedTitle, dateStr, timeOnly));
        }
        if (items.length > MAX_BATCH_OCCURRENCES) {
            return {
                items: [],
                count: 0,
                error: `最多一次创建 ${MAX_BATCH_OCCURRENCES} 条，请缩短日期范围或减少重复日`,
            };
        }
        cursor.setDate(cursor.getDate() + 1);
    }

    if (items.length === 0) {
        return { items: [], count: 0, error: '该日期范围内没有可生成的日程' };
    }

    return { items, count: items.length };
}

/** 默认结束日期：开始日期 + 4 周 */
export function defaultEndDateForStart(startDateStr) {
    const start = parseYmd(startDateStr);
    if (!start) return '';
    const end = new Date(start);
    end.setDate(end.getDate() + 28);
    return formatYmd(end);
}

/** 从 Date 得到 YYYY-MM-DD */
export function formatDateFromDate(d) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
    return formatYmd(d);
}

/** 构建跳转日程页的 state */
export function buildScheduleNavState(createdList, toastPrefix = '已同步') {
    const list = Array.isArray(createdList) ? createdList.filter(Boolean) : []
    if (list.length === 0) return null
    const firstWithTime = list.find((s) => s.start_time || s.remind_at)
    const date =
        firstWithTime?.start_time?.slice(0, 10) ||
        firstWithTime?.remind_at?.slice(0, 10) ||
        undefined
    return {
        date,
        highlightIds: list.map((s) => s.id).filter((id) => id != null),
        toast: `${toastPrefix} ${list.length} 条日程`,
    }
}
