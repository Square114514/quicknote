import { it, expect } from 'vitest'
import { nextReminder } from './reminders'
it('同星期续期七天，跨年每日续期，不改变输入',()=>{
  const at = new Date(2026,11,31,9)
  const weekly = nextReminder({repeat_type:'weekly',repeat_weekday:at.getDay()},at)
  expect(new Date(weekly)).toEqual(new Date(2027,0,7,9))
  expect(new Date(nextReminder({repeat_type:'daily'},at))).toEqual(new Date(2027,0,1,9))
  expect(nextReminder({repeat_type:'none'},at)).toBeNull()
  expect(at.getFullYear()).toBe(2026)
})
