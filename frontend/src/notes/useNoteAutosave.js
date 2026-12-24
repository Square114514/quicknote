import { client } from '../query'
import { fetchNote, detailKey, parseNote } from './queries'
import { useEffect, useReducer, useRef } from 'react'
import api, { getServerUrl, getUser } from '../api'
import { saveQueue } from './queue'
import { draft } from './drafts'

// 路由切回时接管还在保存的队列，避免旧请求完成后删除新草稿。
const saving = new Map()

export function useNoteAutosave(id) {
  const queue = useRef(null)
  const [state, update] = useReducer((s, patch) => ({ ...s, ...patch }), { status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    const user = getUser()?.id
    const origin = getServerUrl()
    const queryKey = detailKey(origin,user,id)
    const tab = sessionStorage.getItem('draft-tab') || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    sessionStorage.setItem('draft-tab', tab)
    const key = JSON.stringify([origin, user, id, tab])
    const report = (status, note) => {
      if (!controller.signal.aborted) update({ status, note })
    }
    const warn = () => update({ warning: '无法使用本地草稿，请保存成功后再离开' })
    const flush = () => queue.current?.flush()
    let session
    async function load() {
      session = saving.get(key)
      if (session) {
        session.report = report
        queue.current = session.queue
        report(session.status, session.queue.current())
        return
      }
      const local = await draft(key).catch(warn)
      if (controller.signal.aborted) return
      let note
      try {
        note = await fetchNote(queryKey,id)
      } catch (error) {
        if (controller.signal.aborted) return
        if (!local || error.response) return update({ status: 'failed', message: error.message })
        note = local
      }
      if (controller.signal.aborted) return
      const send = async row => {
        if (getUser()?.id !== user || getServerUrl() !== origin) throw Error('登录状态已变化')
        const { title, content, category, summary, is_pinned, revision } = row
        const res = await api.put('/notes/' + id, { title, content, category, summary, is_pinned, revision, snapshot: true })
        if (res.code !== 200 || !Number.isInteger(res.data?.revision)) throw Error('保存失败')
        const saved = parseNote(res.data,id)
        if (getUser()?.id === user && getServerUrl() === origin) {
          client.setQueryData(queryKey,saved)
          client.invalidateQueries({queryKey:['notes',origin,user,'list']})
        }
        return saved
      }
      session = { report, status:'saved' }
      session.queue = saveQueue(note, send, value => draft(key, value).catch(warn), (status, value) => {
        session.status = status
        session.report(status,value)
      })
      queue.current = session.queue
      if (local && (local === note || ['title','content','summary','category','is_pinned'].some(k => local[k] !== note[k]))) {
        update({ warning: '已恢复本地草稿' })
        queue.current.edit(local)
      } else {
        report('saved', note)
      }
    }
    load()
    window.addEventListener('pagehide', flush)
    window.addEventListener('blur', flush)
    window.addEventListener('online', flush)
    return () => {
      controller.abort()
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('blur', flush)
      window.removeEventListener('online', flush)
      if (session?.queue) {
        saving.set(key,session)
        session.queue.flush().finally(() => {
          if (saving.get(key) === session) saving.delete(key)
        })
      }
      queue.current = null
    }
  }, [id])
  return { ...state, edit: patch => queue.current?.edit(patch), flush: () => queue.current?.flush(),
    resolve: keep => queue.current?.resolve(keep), current: () => queue.current?.current() }
}
