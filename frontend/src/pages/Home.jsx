import { frameBuffer } from '../voice/frames'
import Review from '../schedules/Review'
import { useState, useEffect, useEffectEvent, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import api, { getUser, canUse } from '../api'

const Capacitor = window.Capacitor
const isNative = Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()

export default function Home() {
    const [recording, setRecording] = useState(false)
    const [pressing, setPressing] = useState(false)
    const draftKey = 'voice:' + api.defaults.baseURL + ':' + getUser()?.id
    const [transcript, setTranscript] = useState(() => sessionStorage.getItem(draftKey) || '')
    const [voiceError, setVoiceError] = useState('')
    const [saving, setSaving] = useState(false)
    const quickTimer = useRef(null)
    const closeTimer = useRef(null)
    const ending = useRef(false)
    const failure = useRef('')
    function updateTranscript(text) {
        setTranscript(text)
        sessionStorage.setItem(draftKey,text)
    }
    const [liveText, setLiveText] = useState('')
    const [recentNotes, setRecentNotes] = useState([])
    const [autoSchedulesInfo, setAutoSchedulesInfo] = useState(null)
    const navigate = useNavigate()
    const user = getUser()
    const touchRef = useRef(false)
    const pressTimer = useRef(null)
    const isLongPress = useRef(false)

    // WebSocket & 音频
    const wsRef = useRef(null)
    const mediaStreamRef = useRef(null)
    const audioContextRef = useRef(null)
    const processorRef = useRef(null)
    const listenerRef = useRef(null)
    const resultRef = useRef({})      // sn -> text
    const attempt = useRef(0)
    const frameStatusRef = useRef(0)  // 0=first, 1=middle, 2=last
    const sendTimerRef = useRef(null)
    const audioQueueRef = useRef(null)
    const reminderTimer = useRef(null)
    const notifReadyRef = useRef(false)

    useEffect(() => { loadRecent() }, [])

    const releaseCapture = useEffectEvent(() => {
        clearTimeout(quickTimer.current)
        clearTimeout(closeTimer.current)
        clearTimeout(pressTimer.current)
        if (!wsRef.current && !sendTimerRef.current) {
            ++attempt.current
            return
        }
        const ws = wsRef.current
        wsRef.current = null
        ws?.close()
        stopRecording('已取消')
    })
    useEffect(() => () => releaseCapture(), [])

    const pollReminders = useEffectEvent(() => checkReminders())
    useEffect(() => {
        pollReminders()
        initLocalNotifications()
        reminderTimer.current = setInterval(pollReminders, 5 * 60 * 1000)
        return () => { if (reminderTimer.current) clearInterval(reminderTimer.current) }
    }, [])

    async function loadRecent() {
        try {
            const res = await api.get('/notes', {params:{view:'brief',limit:3}})
            if (res.code === 200) setRecentNotes(res.data.slice(0, 3))
        } catch { /* 保留当前状态 */ }
    }

    async function initLocalNotifications() {
        if (!isNative) return
        const LocalNotifications = Capacitor?.Plugins?.LocalNotifications
        if (!LocalNotifications) return
        try {
            const perm = await LocalNotifications.requestPermissions()
            notifReadyRef.current = perm?.display === 'granted' || perm?.display === true
        } catch {
            notifReadyRef.current = false
        }
    }

    async function checkReminders() {
        try {
            const res = await api.get('/ai/reminders')
            if (res.code === 200) {
                const list = Array.isArray(res.data) ? res.data : []
                tryScheduleLocalNotifications(list)
                processTriggeredReminders(list)
            }
        } catch { /* 保留当前状态 */ }
    }

    async function processTriggeredReminders(list) {
        const now = Date.now()
        const cache = getRollForwardMap()
        const nextCache = { ...cache }
        for (const item of list || []) {
            const effective = getReminderTime(item)
            if (!effective) continue
            const when = new Date(effective).getTime()
            if (!Number.isFinite(when)) continue
            if (when > now || now - when > 5 * 60 * 1000) continue
            const marker = `${item.id}_${effective}`
            if (nextCache[item.id] === marker) continue
            const nextAt = calcNextRemindAt(item)
            if (!nextAt) {
                nextCache[item.id] = marker
                continue
            }
            try {
                await api.put(`/schedules/${item.id}`, { remind_at: nextAt })
                nextCache[item.id] = marker
            } catch { /* 保留当前状态 */ }
        }
        setRollForwardMap(nextCache)
    }

    function getReminderTime(r) {
        return r?.effective_time || r?.remind_at || r?.start_time || null
    }

    function getRollForwardMap() {
        try {
            return JSON.parse(localStorage.getItem('rollforward_map') || '{}') || {}
        } catch {
            return {}
        }
    }

    function setRollForwardMap(map) {
        try { localStorage.setItem('rollforward_map', JSON.stringify(map || {})) } catch { /* 保留当前状态 */ }
    }

    function calcNextRemindAt(schedule) {
        const base = getReminderTime(schedule)
        if (!base) return null
        const d = new Date(base)
        if (Number.isNaN(d.getTime())) return null
        if (schedule.repeat_type === 'daily') {
            d.setDate(d.getDate() + 1)
            return d.toISOString()
        }
        if (schedule.repeat_type === 'weekly') {
            const targetWeekday = Number(schedule.repeat_weekday)
            const currentWeekday = d.getDay()
            let delta = (targetWeekday - currentWeekday + 7) % 7
            if (delta === 0) delta = 7
            d.setDate(d.getDate() + delta)
            return d.toISOString()
        }
        return null
    }

    function loadScheduledMap() {
        try {
            return JSON.parse(localStorage.getItem('scheduled_local_notifs') || '{}') || {}
        } catch {
            return {}
        }
    }

    function saveScheduledMap(map) {
        try { localStorage.setItem('scheduled_local_notifs', JSON.stringify(map || {})) } catch { /* 保留当前状态 */ }
    }

    async function tryScheduleLocalNotifications(list) {
        if (!isNative) return
        const LocalNotifications = Capacitor?.Plugins?.LocalNotifications
        if (!LocalNotifications) return
        if (!notifReadyRef.current) return

        const scheduled = loadScheduledMap()
        const now = Date.now()

        const notifs = []
        for (const r of list || []) {
            const t = getReminderTime(r)
            if (!t) continue
            const when = new Date(t).getTime()
            if (!Number.isFinite(when) || when <= now + 5000) continue

            const key = String(r.id)
            if (scheduled[key]) continue

            const id = 100000 + Number(r.id || 0)
            notifs.push({
                id,
                title: '🔔 提醒',
                body: r.title || '日程提醒',
                schedule: { at: new Date(when) }
            })
            scheduled[key] = when
        }

        if (notifs.length === 0) return
        try {
            await LocalNotifications.schedule({ notifications: notifs })
            saveScheduledMap(scheduled)
        } catch { /* 保留当前状态 */ }
    }


    // ====== ArrayBuffer -> base64 ======
    function arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer)
        let binary = ''
        for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i])
        }
        return btoa(binary)
    }

    // ====== Float32 -> Int16 PCM ======
    function float32ToInt16(float32Array) {
        const int16 = new Int16Array(float32Array.length)
        for (let i = 0; i < float32Array.length; i++) {
            const s = Math.max(-1, Math.min(1, float32Array[i]))
            int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF
        }
        return int16
    }

    // ====== 重采样 ======
    function downsample(buffer, fromRate, toRate) {
        if (fromRate === toRate) return buffer
        const ratio = fromRate / toRate
        const newLength = Math.round(buffer.length / ratio)
        const result = new Float32Array(newLength)
        for (let i = 0; i < newLength; i++) {
            result[i] = buffer[Math.min(Math.round(i * ratio), buffer.length - 1)]
        }
        return result
    }

    // ====== 解析 IAT 返回结果 ======
    function parseIATResult(resp) {
        if (resp.code !== 0) return null
        const data = resp.data
        if (!data || !data.result) return null
        const result = data.result
        let text = ''
        if (result.ws) {
            for (const ws of result.ws) {
                if (ws.cw) {
                    for (const cw of ws.cw) {
                        text += cw.w
                    }
                }
            }
        }
        return { sn: result.sn, text, ls: result.ls, status: data.status }
    }

    // ====== 发送音频帧到 WebSocket ======
    function sendAudioFrame(ws, audioBase64, status) {
        if (ws.readyState !== WebSocket.OPEN) return

        const frame = { data: { status, format: 'audio/L16;rate=16000', encoding: 'raw', audio: audioBase64 } }

        ws.send(JSON.stringify(frame))
    }

    // ====== 核心：讯飞语音听写 ======
    async function doRecognize() {
        if (wsRef.current) return
        const run = ++attempt.current
        setRecording(true)
        ending.current = false
        failure.current = ''
        setVoiceError('')
        setAutoSchedulesInfo(null)
        setLiveText('')
        resultRef.current = {}
        frameStatusRef.current = 0
        audioQueueRef.current = frameBuffer()

        try {
            // 1. 获取鉴权 URL
            const urlRes = await api.get('/voice/ws-url')
            if (urlRes.code !== 200 || !urlRes.data?.url) {
                throw new Error('无法获取语音服务地址')
            }
            if (run !== attempt.current) return
            const address = new URL(urlRes.data.url, new URL(api.defaults.baseURL, window.location.href))
            address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:'
            const ws = new WebSocket(address.href)
            wsRef.current = ws
            ws.onmessage = (event) => {
                if (wsRef.current !== ws) return
                try {
                    const resp = JSON.parse(event.data)
                    if (resp.ready) {
                        if (run !== attempt.current) return ws.close()
                        const capture = isNative ? startNativeCapture(ws) : startBrowserCapture(ws)
                        capture.catch(() => { if (wsRef.current === ws && run === attempt.current) stopRecording('无法打开麦克风') })
                        return
                    }
                    const parsed = parseIATResult(resp)
                    if (parsed && parsed.text) {
                        resultRef.current[parsed.sn] = parsed.text
                        const allText = Object.keys(resultRef.current)
                            .sort((a, b) => Number(a) - Number(b))
                            .map(k => resultRef.current[k])
                            .join('')
                        setLiveText(allText)
                        sessionStorage.setItem(draftKey, allText)
                    }
                    if (resp.code !== 0) {
                        console.error('讯飞错误:', resp.code, resp.message)
                    }
                    // 最终结果
                    if (resp.data && resp.data.status === 2) {
                        console.log('讯飞识别结束')
                    }
                } catch (e) {
                    console.error('解析结果失败:', e)
                }
            }

            ws.onclose = event => {
                if (wsRef.current !== ws) return
                stopRecording(event.code === 1008 ? event.reason : event.code !== 1000 ? '语音服务暂不可用' : undefined)
            }
        } catch (err) {
            if (run !== attempt.current) return
            setRecording(false)
            setVoiceError(err.message || '语音识别启动失败')
        }
    }

    // ====== 原生 Android 音频采集 ======
    async function startNativeCapture(ws) {
        const VoicePlugin = Capacitor.Plugins.VoiceRecognition
        if (!VoicePlugin) throw Error('语音插件不可用')

        // 监听原生音频数据
        const listener = await VoicePlugin.addListener('audioData', (event) => {
            if (event.data && wsRef.current === ws && listenerRef.current === listener) {
                try { audioQueueRef.current.push(Uint8Array.from(atob(event.data), c => c.charCodeAt(0))) }
                catch { stopRecording('音频积压或格式错误') }
            }
        })

        if (ending.current || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) {
            await listener.remove()
            return
        }
        listenerRef.current = listener
        // 启动原生采集
        const result = await VoicePlugin.startCapture()
        if (ending.current || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) { await VoicePlugin.stopCapture(); return }
        if (!result.success) {
            throw Error('音频采集失败')
        }

        // 定时发送音频帧
        startSendLoop(ws)
    }

    // ====== 浏览器 getUserMedia 音频采集 ======
    async function startBrowserCapture(ws) {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true }
        })
        if (ending.current || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) {
            stream.getTracks().forEach(track => track.stop())
            return
        }
        mediaStreamRef.current = stream

        const audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 })
        audioContextRef.current = audioContext
        const source = audioContext.createMediaStreamSource(stream)
        const processor = audioContext.createScriptProcessor(4096, 1, 1)
        processorRef.current = processor

        processor.onaudioprocess = (e) => {
            const inputData = e.inputBuffer.getChannelData(0)
            const resampled = downsample(inputData, audioContext.sampleRate, 16000)
            const pcm = float32ToInt16(resampled)
            // 转 base64 放入队列
            if (processorRef.current !== processor) return
            try { audioQueueRef.current.push(new Uint8Array(pcm.buffer)) }
            catch (error) { stopRecording(error.message) }
        }

        source.connect(processor)
        processor.connect(audioContext.destination)

        // 定时发送音频帧
        startSendLoop(ws)
    }

    // ====== 40ms 间隔发送音频 ======
    function sendNext(ws, final = false) {
        const bytes = audioQueueRef.current.next(final)
        if (!bytes) return false
        sendAudioFrame(ws, arrayBufferToBase64(bytes.buffer), frameStatusRef.current)
        frameStatusRef.current = 1
        return true
    }
    function startSendLoop(ws) {
        sendTimerRef.current = setInterval(() => {
            if (ending.current || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return
            if (ws.bufferedAmount > 64000) return stopRecording('网络拥塞')
            sendNext(ws)
        }, 40)
    }

    function stopRecording(errorMsg) {
        if (ending.current && wsRef.current?.readyState === WebSocket.OPEN) return
        ending.current = true
        ++attempt.current
        clearTimeout(quickTimer.current)
        clearTimeout(closeTimer.current)
        if (errorMsg && !failure.current) failure.current = errorMsg
        // 停止发送定时器
        if (sendTimerRef.current) {
            clearInterval(sendTimerRef.current)
            sendTimerRef.current = null
        }

        // 原生模式
        if (isNative) {
            const VoicePlugin = Capacitor?.Plugins?.VoiceRecognition
            if (VoicePlugin) VoicePlugin.stopCapture().catch(() => { })
            if (listenerRef.current) { listenerRef.current.remove(); listenerRef.current = null }
        } else {
            // 浏览器模式
            if (processorRef.current) { try { processorRef.current.disconnect() } catch { /* 保留当前状态 */ } processorRef.current = null }
            if (audioContextRef.current) { try { audioContextRef.current.close() } catch { /* 保留当前状态 */ } audioContextRef.current = null }
            if (mediaStreamRef.current) { mediaStreamRef.current.getTracks().forEach(t => t.stop()); mediaStreamRef.current = null }
        }

        // 发送结束帧
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            const closing = wsRef.current
            while (!failure.current && closing.bufferedAmount < 96000 && sendNext(closing,true)) { /* 排空尾帧 */ }
            if (failure.current || !frameStatusRef.current) closing.close()
            else sendAudioFrame(closing, '', 2) // status=2 表示最后一帧
            closeTimer.current = setTimeout(() => {
                if (wsRef.current === closing) closing.close()
            }, 3000)
        } else {
            wsRef.current?.close()
            wsRef.current = null
            finishRecognition(failure.current)
        }

        setPressing(false)
        setRecording(false)
    }

    // ====== 完成识别 ======
    function finishRecognition(errorMsg) {
        setRecording(false)
        setPressing(false)

        if (errorMsg) setVoiceError(errorMsg)

        const allText = Object.keys(resultRef.current)
            .sort((a, b) => Number(a) - Number(b))
            .map(k => resultRef.current[k])
            .join('')

        if (errorMsg === '已取消') return
        if (allText.trim()) {
            updateTranscript(allText)
        } else {
            if (!errorMsg) setVoiceError('未识别到语音内容，请重试')
        }
    }

    // ====== 交互事件 ======
    function handleTouchStart() {
        touchRef.current = true
        isLongPress.current = false
        setPressing(true)
        pressTimer.current = setTimeout(() => { isLongPress.current = true; doRecognize() }, 400)
    }

    function handleTouchEnd(e) {
        e.preventDefault()
        clearTimeout(pressTimer.current)
        touchRef.current = false
        setPressing(false)
        if (recording) {
            stopRecording()
        } else if (!isLongPress.current) {
            doRecognize()
            quickTimer.current = setTimeout(() => stopRecording(), 10000)
        }
    }

    function handleMouseDown() {
        if (touchRef.current) return
        isLongPress.current = false
        setPressing(true)
        pressTimer.current = setTimeout(() => { isLongPress.current = true; doRecognize() }, 400)
    }

    function handleMouseUp() {
        if (touchRef.current) return
        clearTimeout(pressTimer.current)
        setPressing(false)
        if (recording) {
            stopRecording()
        } else if (!isLongPress.current) {
            doRecognize()
            quickTimer.current = setTimeout(() => stopRecording(), 10000)
        }
    }

    async function saveNote(content) {
        if (!content?.trim() || saving) return
        setSaving(true)
        setVoiceError('')
        try {
            const title = content.substring(0, 20) + (content.length > 20 ? '...' : '')
            const res = await api.post('/notes', { title, content, is_voice: true })
            if (res.code === 200) {
                setAutoSchedulesInfo(res.data)
                updateTranscript('')
                loadRecent()
                checkReminders()
            } else if (res.message) {
                setVoiceError('⚠️ 保存笔记失败：' + res.message)
            }
        } catch (err) {
            const msg = err?.response?.data?.message || err?.message || '网络错误'
            setVoiceError('⚠️ 保存失败：' + msg)
        } finally { setSaving(false) }
    }

    return (
        <div className="home-page">
            <p className="home-greeting">你好，{user?.nickname || user?.username || '用户'} 👋</p>
            <h1 className="home-title">QuickNote 速记通</h1>

            <div className={`voice-btn-wrapper ${recording ? 'recording' : ''} ${pressing ? 'pressing' : ''}`}>
                <div className="voice-glow-ring"></div>
                <div className="voice-orb-outer"></div>
                <div className="voice-orb-middle"></div>
                <div className="voice-orb-inner"></div>
                <div className="pulse-ring"></div>
                <div className="pulse-ring" style={{ animationDelay: '0.6s' }}></div>
                <div className="pulse-ring" style={{ animationDelay: '1.2s' }}></div>
                <button
                    className={`voice-btn ${recording ? 'recording' : ''} ${pressing ? 'pressing' : ''}`}
                    aria-label="录音" disabled={!canUse('voice') || saving || !!transcript}
                    onTouchCancel={() => { clearTimeout(pressTimer.current); touchRef.current = false; stopRecording('录音中断') }}
                    onTouchStart={handleTouchStart}
                    onTouchEnd={handleTouchEnd}
                    onMouseDown={handleMouseDown}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={() => { if (pressing && !recording) { clearTimeout(pressTimer.current); setPressing(false) } }}
                    onContextMenu={e => e.preventDefault()}
                    style={{ userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none' }}
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" fill="currentColor" fillOpacity={recording ? "0.3" : "0"} />
                        <path d="M19 10v2a7 7 0 01-14 0v-2" />
                        <line x1="12" y1="19" x2="12" y2="23" />
                        <line x1="8" y1="23" x2="16" y2="23" />
                    </svg>
                </button>
            </div>


            <div className="voice-wave-bars" style={{ opacity: recording ? 1 : 0 }}>
                {[...Array(7)].map((_, i) => <div key={i} className="voice-wave-bar"></div>)}
            </div>

            {recording ? (
                <>
                    <p className="recording-text">✦ 正在聆听，请说话...</p>
                    {liveText && <p className="recording-transcript">{liveText}</p>}
                </>
            ) : (
                <>
                    <p className="voice-hint">{canUse('voice') ? '长按说话 · 松开结束' : '未开通语音识别'}</p>
                    {canUse('voice') && <p className="voice-hint-sub">点按可快速录制</p>}
                </>
            )}

            {voiceError && <p role="alert">{voiceError}</p>}
            {transcript && !recording && (
                <div style={{
                    marginTop: 16, padding: 14, background: 'rgba(255,255,255,0.75)',
                    backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
                    borderRadius: 14, fontSize: 14, color: '#5a4a3a', width: '100%',
                    border: '1px solid rgba(255,255,255,0.6)', textAlign: 'left',
                    boxShadow: '0 4px 16px rgba(180,140,120,0.1)'
                }}>
                    <div style={{ fontSize: 12, color: '#9b7dbd', fontWeight: 600, marginBottom: 6 }}>🎤 语音识别结果</div>
                    <textarea className="form-input" aria-label="核对转写" value={transcript} disabled={saving} onChange={e=>updateTranscript(e.target.value)}/>
                    <button className="btn btn-primary" disabled={saving} onClick={()=>saveNote(transcript)}>确认保存笔记</button>
                    <button className="btn btn-outline" disabled={saving} onClick={()=>updateTranscript('')}>放弃转写</button>
                </div>
            )}

            {autoSchedulesInfo && (
                <div style={{
                    marginTop: 12, padding: 12, background: 'rgba(236, 253, 245, 0.8)',
                    backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
                    borderRadius: 14, fontSize: 13, color: '#065f46', width: '100%',
                    border: '1px solid rgba(16, 185, 129, 0.25)', textAlign: 'left',
                    boxShadow: '0 4px 16px rgba(16, 185, 129, 0.08)'
                }}>
                    <Review content={autoSchedulesInfo.content} note={autoSchedulesInfo}/>
                    <button className="btn btn-outline" onClick={()=>navigate('/notes/'+autoSchedulesInfo.id)}>打开原笔记</button>
                    <button className="btn btn-sm btn-outline" onClick={() => navigate('/schedule')}>手动管理日程</button>
                </div>
            )}

            {recentNotes.length > 0 && (
                <div className="home-recent">
                    <h3 className="home-recent-title">最近笔记</h3>
                    {recentNotes.map(note => (
                        <div key={note.id} className="note-card" onClick={() => navigate(`/notes/${note.id}`)}>
                            <div className="note-card-title">{note.title || '无标题'}</div>
                            <div className="note-card-summary">{note.content?.substring(0, 60)}</div>
                            <div className="note-card-footer">
                                <div className="note-card-tags">
                                    <span className="tag-badge">{note.category}</span>
                                    {note.is_voice ? <span className="tag-badge" style={{ background: '#fef3c7', color: '#d97706' }}>🎤 语音</span> : null}
                                </div>
                                <span className="note-card-time">{new Date(note.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
