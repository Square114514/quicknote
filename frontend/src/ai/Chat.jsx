import { useEffect, useReducer, useRef, useState } from 'react'
import api, { canUse, getToken } from '../api'
import { readStream } from './readStream'

const initial = { history:[], answer:'', error:'', busy:false }
export default function Chat({ content, selection, edit }) {
  const [question,setQuestion] = useState('')
  const [state,update] = useReducer((s,patch)=>({...s,...patch}),initial)
  const active = useRef(null)
  const {history,answer,error,busy,source} = state
  useEffect(()=>()=>{active.current?.abort();active.current=null},[])
  if (!canUse('ai')) return null
  async function run(retry) {
    if (active.current) return
    const area = selection?.current
    const start = area?.selectionStart ?? 0
    const end = area?.selectionEnd ?? 0
    const basis = retry ? source : { content, start, end, prompt:question.trim() }
    const context = basis.start === basis.end ? basis.content : basis.content.slice(basis.start,basis.end)
    const message = {role:'user',content:basis.prompt + (context ? '\n参考原文：\n'+context : '')}
    const controller = new AbortController()
    active.current = controller
    update({busy:true,answer:'',error:'',source:basis})
    let output = '', frame
    const timer = setTimeout(()=>controller.abort('timeout'),65000)
    try {
      const res = await fetch(api.defaults.baseURL+'/ai/chat',{
        method:'POST', signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+getToken()},
        body:JSON.stringify({messages:[...history.slice(-12),message]})
      })
      if (!res.ok) throw Error((await res.json()).message || '生成失败')
      await readStream(res.body,text=>{
        output += text
        frame ??= requestAnimationFrame(()=>{
          frame = null
          if (active.current === controller) update({answer:output})
        })
      })
      if (!output) throw Error('未收到正文')
      update({history:[...history,{role:'user',content:basis.prompt},{role:'assistant',content:output}],answer:output})
      setQuestion('')
    } catch (err) {
      update({answer:output,error:controller.signal.aborted ?
        (controller.signal.reason === 'timeout' ? '请求超时' : '已停止') : err.message})
    } finally {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      active.current = null
      update({busy:false})
    }
  }
  function apply(replace) {
    if (content !== source.content || busy || error) return
    const from = source.start === source.end ? 0 : source.start
    const to = source.start === source.end ? content.length : source.end
    edit({content:replace ? content.slice(0,from)+answer+content.slice(to) :
      content.slice(0,to)+'\n'+answer+content.slice(to)})
    update({answer:''})
  }
  return <section className="chat-panel">
    <p>多轮助手 · 发送时附上选区，无选区时附上全文</p>
    <div style={{maxHeight:320,overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>
      {history.map((m,i)=><p key={i}><strong>{m.role==='user'?'我':'助手'} </strong>{m.content}</p>)}
      {(busy || error) && <p>{answer}</p>}
    </div>
    <input className="form-input" value={question} disabled={busy} placeholder="提问、摘要或改写…" onChange={e=>setQuestion(e.target.value)}/>
    {busy ? <button className="btn btn-outline" onClick={()=>active.current.abort()}>停止生成</button> :
      <button className="btn btn-primary" disabled={!question.trim()} onClick={()=>run(false)}>发送</button>}
    {error && <span role="alert">{error}<button onClick={()=>run(true)}>重试</button></span>}
    {!busy && (history.length>0 || error) && <button className="btn btn-outline" onClick={()=>update(initial)}>清空会话</button>}
    {edit && answer && !busy && !error && (content !== source.content ?
      <p>原文已改变，无法直接应用</p> : <>
        <details><summary>对照原文</summary>{content.slice(source.start,source.end) || content}</details>
        <button className="btn btn-outline" onClick={()=>apply(false)}>插入结果</button>
        <button className="btn btn-outline" onClick={()=>apply(true)}>替换{source.start===source.end?'全文':'选区'}</button>
      </>)}
  </section>
}
