import { useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../api'

export default function Knowledge() {
  const [question,setQuestion] = useState('')
  const [sources,setSources] = useState(null)
  const [error,setError] = useState('')
  const [pending,setPending] = useState(false)
  async function ask(event) {
    event.preventDefault()
    setPending(true)
    setError('')
    setSources(null)
    try {
      const response = await api.post('/notes/knowledge',{q:question})
      setSources(response.data.sources)
    } catch (err) { setError(err.message) }
    finally { setPending(false) }
  }
  return <section className="summary-box">
    <h3>从我的笔记查找答案</h3>
    <form onSubmit={ask}>
      <input className="form-input" placeholder="关键词或简短问题，例如前端组会几点？" maxLength={100}
        value={question} disabled={pending} onChange={e=>{setQuestion(e.target.value);setSources(null)}}/>
      <button className="btn btn-outline" disabled={pending || !question.trim()}>{pending?'查找中…':'查找原文'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {sources?.length === 0 && <p>证据不足，请尝试更短的关键词。</p>}
    {sources?.map(({id,title,excerpt,start},i)=><article key={id}>
      <Link to={`/notes/${id}?start=${start}&length=${excerpt.length}`}>[{i+1}] {title || '无标题'}</Link>
      <blockquote style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{excerpt}</blockquote>
    </article>)}
  </section>
}
