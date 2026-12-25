import { useState, useEffect, useEffectEvent, useRef } from 'react'
import api from '../api'
import { frameBuffer } from './frames'
import { arrayBufferToBase64, downsample, float32ToInt16, parseIATResult, sendAudioFrame } from './protocol'

const Capacitor = window.Capacitor
const isNative = Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()

export function useVoiceRecorder({ draftKey, onStart, onTranscript, onError }) {
    const [recording, setRecording] = useState(false)
    const [pressing, setPressing] = useState(false)
    const quickTimer = useRef(null)
    const closeTimer = useRef(null)
    const ending = useRef(false)
    const failure = useRef('')
    const [liveText, setLiveText] = useState('')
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

    // ====== 核心：讯飞语音听写 ======
    async function doRecognize() {
        if (wsRef.current) return
        const run = ++attempt.current
        setRecording(true)
        ending.current = false
        failure.current = ''
        onStart()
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
            onError(err.message || '语音识别启动失败')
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

        if (errorMsg) onError(errorMsg)

        const allText = Object.keys(resultRef.current)
            .sort((a, b) => Number(a) - Number(b))
            .map(k => resultRef.current[k])
            .join('')

        if (errorMsg === '已取消') return
        if (allText.trim()) {
            onTranscript(allText)
        } else {
            if (!errorMsg) onError('未识别到语音内容，请重试')
        }
    }


    function beginPress() {
        isLongPress.current = false
        setPressing(true)
        pressTimer.current = setTimeout(() => { isLongPress.current = true; doRecognize() }, 400)
    }

    function endPress() {
        clearTimeout(pressTimer.current)
        setPressing(false)
        if (recording) {
            stopRecording()
        } else if (!isLongPress.current) {
            doRecognize()
            quickTimer.current = setTimeout(() => stopRecording(), 10000)
        }
    }
    return {
        recording, pressing, liveText,
        buttonProps: {
            onTouchStart() {
                touchRef.current = true
                beginPress()
            },
            onTouchEnd(event) {
                event.preventDefault()
                touchRef.current = false
                endPress()
            },
            onTouchCancel() {
                clearTimeout(pressTimer.current)
                touchRef.current = false
                stopRecording('录音中断')
            },
            onMouseDown() {
                if (!touchRef.current) beginPress()
            },
            onMouseUp() {
                if (!touchRef.current) endPress()
            },
            onMouseLeave() {
                if (pressing && !recording) {
                    clearTimeout(pressTimer.current)
                    setPressing(false)
                }
            },
        },
    }
}
