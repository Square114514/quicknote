import { it, expect } from 'vitest'
import { normalize } from './proposals'
const existing = { target_id:1, before:{title:'健身',start_time:'2027-01-06 09:00'}, version:'demo', confidence:1 }
it('否定句即使被误判也不会显示删除操作',()=>{
  expect(normalize({...existing,action:'delete'},'明天的组会先别取消')).toBeNull()
})
it('修改保留目标，跨日保留日期，缺时间留空待用户补充',()=>{
  const next = normalize({...existing,action:'update',start_time:'2027-01-06 08:00'},'把周三健身改到八点')
  expect(next).toMatchObject({title:'健身',target_id:1,start_time:'2027-01-06 08:00'})
  const overnight = {action:'create',confidence:1,start_time:'2027-01-06 23:00',end_time:'2027-01-07 01:00'}
  expect(normalize(overnight,'跨日值班')).toMatchObject(overnight)
  expect(normalize({action:'create',confidence:1},'开会').start_time).toBe('')
})
it.each([null, 'bad-json', {action:'delete',confidence:1}, {...existing,action:'drop'},
  {...existing,action:'complete',confidence:2}, {...existing,action:'update',start_time:'2027-01-01T09:00Z'}])('无效操作不进入确认面板',raw=>{
  expect(normalize(raw,'')).toBeNull()
})
