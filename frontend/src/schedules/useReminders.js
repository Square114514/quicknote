import { useCallback, useEffect, useRef } from 'react'
import api, { getServerUrl, getUser } from '../api'
import { nextReminder } from './reminders'

export function useReminders() {
  const ready = useRef(false)
  const pending = useRef(null)
  const owner = getUser()?.id
  const origin = getServerUrl()
  const plugin = window.Capacitor?.Plugins?.LocalNotifications
  const refresh = useCallback(async () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    const current = () => !signal.aborted && owner === getUser()?.id && origin === getServerUrl()
    try {
      const { data } = await api.get('/ai/reminders', { signal })
      const notifications = []
      const now = Date.now()
      for (const item of data) {
        if (!current()) return
        const at = new Date(item.effective_time)
        if (!Number.isFinite(+at)) continue
        if (+at > now) {
          if (plugin && ready.current) notifications.push({
            id:100000+item.id, title:'日程提醒', body:item.title, schedule:{ at }
          })
        } else if (now - at <= 300000) {
          const next = nextReminder(item,at)
          if (next) await api.put('/schedules/'+item.id, {
            remind_at:next, expected_time:item.effective_time,
          }, { signal })
        }
      }
      if (current() && notifications.length) await plugin.schedule({ notifications })
    } catch { /* 网络或插件不可用时，下次轮询重试 */ }
  },[owner,origin,plugin])

  useEffect(()=>{
    let live = true
    async function start() {
      if (plugin) {
        try {
          const permission = await plugin.requestPermissions()
          ready.current = permission.display === 'granted' || permission.display === true
        } catch { ready.current = false }
      }
      if (live) refresh()
    }
    start()
    const timer = setInterval(refresh,300000)
    return () => {
      live = false
      pending.current?.abort()
      clearInterval(timer)
    }
  },[plugin,refresh])
  return refresh
}
