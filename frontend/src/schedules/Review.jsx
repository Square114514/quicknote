import { useState } from 'react'
import api, { canUse } from '../api'

const labels = { create:'新增', update:'修改', delete:'删除', complete:'完成' }
const fields = { start_time:'开始', end_time:'结束', remind_at:'提醒' }
const newKey = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')

function normalize(op) {
  if (!op || !Object.hasOwn(labels,op.action) || !Number.isFinite(op.confidence) ||
    op.confidence < 0.5 || op.confidence > 1 || (op.action !== 'create' && !op.before)) return null
  const row = { action:op.action, target_id:op.target_id, confidence:op.confidence,
    before:op.before, version:op.version, title:op.title ?? op.before?.title ?? '' }
  if (typeof row.title !== 'string') return null
  for (const field of Object.keys(fields)) {
    const time = op[field] ?? op.before?.[field] ?? ''
    if (typeof time !== 'string') return null
    row[field] = time.slice(0,16).replace('T',' ')
  }
  return row
}

export default function Review({ content, note, flush }) {
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  if (!canUse('ai')) return null
  async function extract() {
    setBusy(true)
    setMessage('')
    try {
      const saved = flush ? await flush() : note
      if (flush && (!saved || saved.content !== content)) throw Error('请先保存当前笔记')
      const res = await api.post('/ai/extract-schedules', { transcript:content })
      const raw = res.data?.suggestions
      if (!Array.isArray(raw)) throw Error('无法解析模型结果，请重试')
      const rows = raw.map(normalize).filter(Boolean)
      if (raw.length !== rows.length) setMessage('已过滤不可靠或目标不明确的建议')
      else if (!rows.length) setMessage('未识别到日程操作')
      if (rows.length) setDraft({ rows, content, note:saved, key:newKey() })
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false) }
  }
  function change(index, patch) {
    const rows = draft.rows.flatMap((row,i) => i !== index ? [row] : patch ? [{...row,...patch}] : [])
    setDraft(rows.length ? {...draft,rows} : null)
  }
  async function submit() {
    const deletes = draft.rows.filter(row => row.action === 'delete')
    if (!draft.done && deletes.length && !window.confirm('确认删除：' + deletes.map(r => r.title).join('、') + '？')) return
    setBusy(true)
    try {
      const body = draft.done ? {} : { timezone:'Asia/Shanghai', note_id:draft.note?.id,
        revision:draft.note?.revision, operations:draft.rows.map(row => ({...row, confirmDelete:row.action === 'delete'})) }
      const result = await api.post(draft.done ? '/schedules/undo' : '/schedules/confirm', body,
        { headers:{'Idempotency-Key':draft.key} })
      if (result.code !== 200) throw Error(result.message)
      setMessage((draft.done ? '已撤销 ' : '已执行 ') + result.data.count + ' 项')
      setDraft(draft.done ? null : {...draft,done:true})
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false) }
  }
  return <section className="schedule-review">
    {!draft && <button className="btn btn-outline" disabled={busy || !content?.trim()} onClick={extract}>
      {busy ? '提取中…' : '提取日程建议'}</button>}
    {draft && !draft.done && <>
      <p>待确认 · 北京时间 · {draft.note?.title || '当前输入'}</p>
      {draft.rows.map((row,i) => <fieldset key={i} disabled={busy} style={{minWidth:0}}>
        <legend>{labels[row.action]} · {Math.round(row.confidence*100)}%</legend>
        {row.before && <p>原日程：{row.before.title} {row.before.start_time} 结束 {row.before.end_time || '未设'} 提醒 {row.before.remind_at || '未设'}</p>}
        {['create','update'].includes(row.action) && <>
          <input className="form-input" aria-label="日程标题" value={row.title} onChange={e=>change(i,{title:e.target.value})}/>
          {Object.entries(fields).map(([field,label]) => <label key={field}>{label}
            <input type="datetime-local" className="form-input" value={row[field].replace(' ','T')}
              onChange={e=>change(i,{[field]:e.target.value.replace('T',' ')})}/></label>)}
        </>}
        <button className="btn btn-outline" onClick={()=>change(i,null)}>移除此项</button>
      </fieldset>)}
      {draft.content !== content && <p>原文已变化，请取消并重新提取</p>}
    </>}
    <p role="status">{message}</p>
    {draft && <>
      <button className="btn btn-primary" disabled={busy || (!draft.done && draft.content !== content)}
        onClick={submit}>{draft.done ? '撤销本次执行' : '确认执行'}</button>
      <button className="btn btn-outline" disabled={busy} onClick={()=>{setDraft(null); setMessage('')}}>{draft.done ? '关闭' : '取消'}</button>
    </>}
  </section>
}
