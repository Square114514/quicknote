import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api, { isLoggedIn } from '../api'
import { parseShareCode, shareTypeLabel } from '../utils/shareUtils'
import { getRepeatLabel } from '../utils/scheduleUtils'

function formatDateTime(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleString()
}

export default function ShareView() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const codeFromUrl = searchParams.get('code')
  const isDirectView = Boolean(codeFromUrl)

  const [linkInput, setLinkInput] = useState(codeFromUrl || '')
  const [share, setShare] = useState(null)
  const [shareCode, setShareCode] = useState('')
  const [loading, setLoading] = useState(Boolean(codeFromUrl))
  const [importing, setImporting] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (codeFromUrl) {
      const controller = new AbortController()
      api.get('/share/preview/' + encodeURIComponent(codeFromUrl),{signal:controller.signal}).then(res => {
        if (controller.signal.aborted) return
        setLinkInput(codeFromUrl)
        setShare(res.code === 200 ? res.data : null)
        setShareCode(res.code === 200 ? codeFromUrl : '')
        setMessage(res.code === 200 ? '' : res.message || '分享不可用')
      }).catch(error => {
        if (!controller.signal.aborted) setMessage(error.message)
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
      return () => controller.abort()
    }
  }, [codeFromUrl])

  async function loadShare(input) {
    const code = parseShareCode(input)
    if (!code) {
      setShare(null)
      setShareCode('')
      setMessage('请输入有效的分享链接或分享码')
      setLoading(false)
      return
    }
    setLoading(true)
    setMessage('')
    try {
      const res = await api.get(`/share/preview/${code}`)
      if (res.code === 200) {
        setShare(res.data)
        setShareCode(code)
      } else {
        setShare(null)
        setShareCode('')
        setMessage(res.message || '无法加载分享内容')
      }
    } catch (err) {
      setShare(null)
      setShareCode('')
      setMessage(err.response?.data?.message || '网络错误，请确认后端已启动')
    }
    setLoading(false)
  }

  async function handleImport() {
    if (!isLoggedIn()) {
      sessionStorage.setItem('pendingImportCode', shareCode || parseShareCode(linkInput) || '')
      navigate('/login')
      return
    }
    const code = shareCode || parseShareCode(linkInput)
    if (!code) return
    setImporting(true)
    setMessage('')
    try {
      const res = await api.post('/share/import', { code })
      if (res.code === 200) {
        setMessage(`✅ ${res.message}`)
        if (res.data?.type === 'note' && res.data?.item?.id) {
          setTimeout(() => navigate(`/notes/${res.data.item.id}`), 800)
        } else if (res.data?.type === 'schedule') {
          setTimeout(() => navigate('/schedule'), 800)
        }
      } else {
        setMessage(res.message || '导入失败')
      }
    } catch (err) {
      setMessage(err.response?.data?.message || '导入失败')
    }
    setImporting(false)
  }

  function renderNoteBody(p) {
    return (
      <article className="share-view-card">
        <h1 className="share-view-title">{p.title || '无标题'}</h1>
        <div className="share-view-meta">
          {p.category && <span className="share-view-tag">{p.category}</span>}
          {p.tags && <span className="share-view-tag share-view-tag-muted">{p.tags}</span>}
        </div>
        {p.summary && (
          <section className="share-view-block">
            <h2 className="share-view-label">摘要</h2>
            <p className="share-view-text">{p.summary}</p>
          </section>
        )}
        <section className="share-view-block">
          <h2 className="share-view-label">正文</h2>
          <div className="share-view-content">{p.content || '（无正文）'}</div>
        </section>
      </article>
    )
  }

  function renderScheduleBody(p) {
    return (
      <article className="share-view-card">
        <h1 className="share-view-title">{p.title || '无标题'}</h1>
        {p.description && (
          <section className="share-view-block">
            <h2 className="share-view-label">说明</h2>
            <p className="share-view-text">{p.description}</p>
          </section>
        )}
        <section className="share-view-block share-view-facts">
          {p.start_time && (
            <div className="share-view-fact">
              <span className="share-view-fact-icon">📅</span>
              <div>
                <div className="share-view-fact-label">开始时间</div>
                <div className="share-view-fact-value">{formatDateTime(p.start_time)}</div>
              </div>
            </div>
          )}
          {p.end_time && (
            <div className="share-view-fact">
              <span className="share-view-fact-icon">🏁</span>
              <div>
                <div className="share-view-fact-label">结束时间</div>
                <div className="share-view-fact-value">{formatDateTime(p.end_time)}</div>
              </div>
            </div>
          )}
          {p.remind_at && (
            <div className="share-view-fact">
              <span className="share-view-fact-icon">🔔</span>
              <div>
                <div className="share-view-fact-label">提醒时间</div>
                <div className="share-view-fact-value">{formatDateTime(p.remind_at)}</div>
              </div>
            </div>
          )}
          <div className="share-view-fact">
            <span className="share-view-fact-icon">🔁</span>
            <div>
              <div className="share-view-fact-label">重复</div>
              <div className="share-view-fact-value">{getRepeatLabel(p)}</div>
            </div>
          </div>
        </section>
      </article>
    )
  }

  function renderShareContent() {
    if (!share?.preview) return null
    return share.type === 'schedule'
      ? renderScheduleBody(share.preview)
      : renderNoteBody(share.preview)
  }

  return (
    <div className="share-view-page">
      <div className="page-header-bar">
        <button
          type="button"
          className="back-btn"
          onClick={() => navigate(isLoggedIn() ? '/' : '/login')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h1 className="page-title-text">
          {share ? `分享的${shareTypeLabel(share.type)}` : isDirectView ? '分享内容' : '导入分享'}
        </h1>
        <span />
      </div>

      {loading && (
        <div className="share-view-loading">
          <div className="spinner" />
          <p>正在加载分享内容…</p>
        </div>
      )}

      {!loading && message && !share && (
        <div className="import-message error">{message}</div>
      )}

      {!loading && share && (
        <>
          <div className="share-view-banner">
            <span className="import-type-badge">{shareTypeLabel(share.type)}</span>
            {share.sharerNickname && (
              <span className="import-sharer">分享者：{share.sharerNickname}</span>
            )}
            {share.expiresAt && (
              <span className="share-view-expire">
                有效期至 {new Date(share.expiresAt).toLocaleDateString()}
              </span>
            )}
          </div>

          {renderShareContent()}

          {message && (
            <div className={`import-message ${message.startsWith('✅') ? 'success' : 'error'}`}>
              {message}
            </div>
          )}

          <div className="share-view-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={importing}
              onClick={handleImport}
            >
              {importing ? '导入中…' : isLoggedIn() ? `保存到我的${shareTypeLabel(share.type)}` : '登录并保存'}
            </button>
          </div>
        </>
      )}

      {!isDirectView && !loading && !share && (
        <div className="share-view-manual">
          <p className="import-share-desc">
            输入好友分享的链接或分享码，打开后即可查看笔记/日程全文。
          </p>
          <div className="form-group">
            <label className="form-label">分享链接 / 分享码</label>
            <input
              className="form-input"
              value={linkInput}
              onChange={e => setLinkInput(e.target.value)}
              placeholder="例如 ABC12XYZ 或 https://.../#/share?code=..."
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={!linkInput.trim()}
            onClick={() => loadShare(linkInput)}
          >
            打开分享
          </button>
        </div>
      )}
    </div>
  )
}
