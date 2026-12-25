import { useState } from 'react'
import { useVoiceRecorder } from './useVoiceRecorder'
import Review from '../schedules/Review'
import { useNavigate } from 'react-router-dom'
import api, { getUser, canUse } from '../api'

export default function VoiceNote({ onSaved }) {
    const draftKey = 'voice:' + api.defaults.baseURL + ':' + getUser()?.id
    const [transcript, setTranscript] = useState(() => sessionStorage.getItem(draftKey) || '')
    const [voiceError, setVoiceError] = useState('')
    const [saving, setSaving] = useState(false)
    const [autoSchedulesInfo, setAutoSchedulesInfo] = useState(null)
    const navigate = useNavigate()
    const { recording, pressing, liveText, buttonProps } = useVoiceRecorder({
        draftKey,
        onStart() {
            setVoiceError('')
            setAutoSchedulesInfo(null)
        },
        onTranscript: updateTranscript,
        onError: setVoiceError,
    })

    function updateTranscript(text) {
        setTranscript(text)
        sessionStorage.setItem(draftKey,text)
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
                onSaved()
            } else if (res.message) {
                setVoiceError('⚠️ 保存笔记失败：' + res.message)
            }
        } catch (err) {
            const msg = err?.response?.data?.message || err?.message || '网络错误'
            setVoiceError('⚠️ 保存失败：' + msg)
        } finally { setSaving(false) }
    }

    return (
        <>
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
                    {...buttonProps}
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
        </>
    )
}
