import { z } from 'zod'

const time = z.string().regex(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$/).nullish()
const fields = z.object({
  title:z.string().max(256).nullish(),start_time:time,end_time:time,remind_at:time,
})
const schema = fields.extend({
  action:z.enum(['create','update','complete','delete']),
  target_id:z.number().int().positive().nullish(),
  confidence:z.number().min(0.5).max(1),
  version:z.string().nullish(),
  before:fields.nullish(),
})

export function normalize(input: unknown, transcript:string) {
  const result = schema.safeParse(input)
  if (!result.success) return null
  const op = result.data
  if (op.action === 'create' ? op.target_id != null : !op.target_id || !op.before || !op.version) return null
  if (op.action === 'delete' && /(别|不要|不用|暂不|不想|无需|不能).{0,8}(取消|删|去掉)/u.test(transcript)) return null
  const value = (key:'start_time'|'end_time'|'remind_at') =>
    (op[key] ?? op.before?.[key] ?? '').slice(0,16).replace('T',' ')
  return {...op,title:op.title ?? op.before?.title ?? '',start_time:value('start_time'),
    end_time:value('end_time'),remind_at:value('remind_at')}
}
