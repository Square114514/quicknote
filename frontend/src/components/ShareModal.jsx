import { useState, useEffect } from 'react'
import api from '../api'
import { buildShareUrl, qrCodeImageUrl } from '../utils/shareUtils'

export default function ShareModal({ type, resourceId, title, onClose }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [shareData, setShareData] = useState(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    createShare()
  }, [type, resourceId])

  async function createShare() {
    setLoading(true)
    setError('')
    try {
      const path = type === 'schedule' ? `/share/schedule/${resourceId}` : `/share/note/${resourceId}`
      const res = await api.post(path)
      if (res.code === 200) {
        const shortUrl = buildShareUrl(res.data.code)
        setShareData({ ...res.data, shortUrl, shareUrl: shortUrl })
      } else {
        setError(res.message || '生成分享失败')
      }
    } catch {
      setError('网络错误，请重试')
    }
    setLoading(false)
  }

  async function copyLink() {
    if (!shareData?.shortUrl) return
    try {
      await navigator.clipboard.writeText(shareData.shortUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      const input = document.createElement('input')
      input.value = shareData.shortUrl
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      document.body.removeChild(input)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const typeLabel = type === 'schedule' ? '日程' : '笔记'

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box share-modal" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 className="modal-title" style={{ margin: 0 }}>分享{typeLabel}</h3>
          <button type="button" className="modal-close" onClick={onClose}>×</button>
        </div>

        {title && (
          <p className="share-modal-subtitle" title={title}>
            {title}
          </p>
        )}

        {loading && (
          <div className="share-modal-loading">
            <div className="spinner" />
            <span>正在生成分享链接…</span>
          </div>
        )}

        {!loading && error && (
          <div className="share-modal-error">
            <p>{error}</p>
            <button type="button" className="btn btn-primary" onClick={createShare}>重试</button>
          </div>
        )}

        {!loading && shareData && (
          <div className="share-modal-body">
            <div className="share-qr-wrap">
              <img
                src={qrCodeImageUrl(shareData.shortUrl, 180)}
                alt="分享二维码"
                width={180}
                height={180}
                className="share-qr-img"
              />
              <p className="share-qr-hint">扫码或打开链接即可查看分享内容</p>
            </div>

            <div className="form-group">
              <label className="form-label">分享码</label>
              <div className="share-code-row">
                <code className="share-code">{shareData.code}</code>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">短链接</label>
              <div className="share-link-row">
                <input
                  className="form-input share-link-input"
                  readOnly
                  value={shareData.shortUrl}
                />
                <button type="button" className="btn btn-primary btn-sm" onClick={copyLink}>
                  {copied ? '已复制' : '复制'}
                </button>
              </div>
            </div>

            {shareData.expiresAt && (
              <p className="share-expire-hint">
                链接有效期至 {new Date(shareData.expiresAt).toLocaleDateString()}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
