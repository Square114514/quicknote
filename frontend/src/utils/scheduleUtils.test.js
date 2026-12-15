import { describe, it, expect } from 'vitest';
import {
  parseScheduleDate,
  toInputDateTime,
  getRepeatLabel,
  scheduleOnDate,
  buildScheduleNavState,
  expandScheduleOccurrences,
  computeDefaultRemindAt,
  defaultEndDateForStart,
} from './scheduleUtils';

describe('scheduleUtils', () => {
  it('parseScheduleDate returns Date from start_time', () => {
    const d = parseScheduleDate({ start_time: '2099-01-15 10:00:00' });
    expect(d).toBeInstanceOf(Date);
    expect(d.getFullYear()).toBe(2099);
  });

  it('parseScheduleDate returns null when no time fields', () => {
    expect(parseScheduleDate({})).toBeNull();
  });

  it('toInputDateTime formats datetime-local string', () => {
    const s = toInputDateTime('2099-06-01T14:30:00');
    expect(s).toMatch(/^2099-06-01T14:30$/);
  });

  it('getRepeatLabel covers none/daily/weekly', () => {
    expect(getRepeatLabel({ repeat_type: 'none' })).toBe('一次性');
    expect(getRepeatLabel({ repeat_type: 'daily' })).toBe('每日');
    expect(getRepeatLabel({ repeat_type: 'weekly', repeat_weekday: 1 })).toBe('每周周一');
  });

  it('scheduleOnDate matches start_time or remind_at prefix', () => {
    expect(scheduleOnDate({ start_time: '2099-07-01 09:00' }, '2099-07-01')).toBe(true);
    expect(scheduleOnDate({ remind_at: '2099-07-01 08:00' }, '2099-07-01')).toBe(true);
    expect(scheduleOnDate({ start_time: '2099-07-02 09:00' }, '2099-07-01')).toBe(false);
  });

  it('buildScheduleNavState returns highlight ids and date', () => {
    const state = buildScheduleNavState([
      { id: 1, start_time: '2099-08-01 10:00:00' },
      { id: 2, start_time: '2099-08-01 14:00:00' },
    ]);
    expect(state.date).toBe('2099-08-01');
    expect(state.highlightIds).toEqual([1, 2]);
    expect(state.toast).toContain('2 条日程');
  });

  it('buildScheduleNavState returns null for empty list', () => {
    expect(buildScheduleNavState([])).toBeNull();
  });

  it('computeDefaultRemindAt subtracts 30 minutes', () => {
    expect(computeDefaultRemindAt('2099-01-01 10:00')).toBe('2099-01-01 09:30');
  });

  it('expandScheduleOccurrences daily for 7 days', () => {
    const r = expandScheduleOccurrences({
      title: '晨跑',
      repeatType: 'daily',
      startDate: '2099-01-01',
      endDate: '2099-01-07',
      timeOnly: '08:00',
    });
    expect(r.error).toBeUndefined();
    expect(r.count).toBe(7);
    expect(r.items[0].start_time).toBe('2099-01-01 08:00');
    expect(r.items[6].start_time).toBe('2099-01-07 08:00');
    expect(r.items.every((i) => i.repeat_type === 'none')).toBe(true);
  });

  it('expandScheduleOccurrences weekly Mon Wed Fri for 2 weeks', () => {
    const r = expandScheduleOccurrences({
      title: '组会',
      repeatType: 'weekly',
      startDate: '2099-01-01',
      endDate: '2099-01-14',
      timeOnly: '14:00',
      weekdays: [1, 3, 5],
    });
    expect(r.count).toBe(6);
  });

  it('expandScheduleOccurrences rejects empty weekdays', () => {
    const r = expandScheduleOccurrences({
      title: 'x',
      repeatType: 'weekly',
      startDate: '2099-01-01',
      endDate: '2099-01-07',
      weekdays: [],
    });
    expect(r.error).toMatch(/星期/);
  });

  it('expandScheduleOccurrences rejects span over 90 days', () => {
    const r = expandScheduleOccurrences({
      title: 'x',
      repeatType: 'daily',
      startDate: '2099-01-01',
      endDate: '2099-05-01',
      timeOnly: '09:00',
    });
    expect(r.error).toMatch(/90/);
  });

  it('expandScheduleOccurrences none creates single item', () => {
    const r = expandScheduleOccurrences({
      title: '会议',
      repeatType: 'none',
      startDateTime: '2099-06-01T15:00',
    });
    expect(r.count).toBe(1);
    expect(r.items[0].start_time).toBe('2099-06-01 15:00');
  });

  it('defaultEndDateForStart adds 28 days', () => {
    expect(defaultEndDateForStart('2099-01-01')).toBe('2099-01-29');
  });
});
