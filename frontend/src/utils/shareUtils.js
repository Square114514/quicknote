import qrcode from 'qrcode-generator'
import { getServerUrl } from '../api'

/** 从链接或纯分享码中解析 code */
export function parseShareCode(input) {
  if (!input || typeof input !== 'string') return null
  const trimmed = input.trim()
  const patterns = [
    /[#/]share\?code=([A-Za-z0-9]+)/i,
    /[#/]import\?code=([A-Za-z0-9]+)/i,
    /[#/]share\/([A-Za-z0-9]+)/i,
    /[?&]code=([A-Za-z0-9]+)/i,
  ]
  for (const re of patterns) {
    const m = trimmed.match(re)
    if (m) return m[1].toUpperCase()
  }
  if (/^[A-Za-z0-9]{6,12}$/.test(trimmed)) return trimmed.toUpperCase()
  return null
}

/** 构建可分享的短链接（Hash 路由） */
export function buildShareUrl(code) {
  const c = String(code || '').trim().toUpperCase()
  const isNative = typeof window !== 'undefined'
    && window.Capacitor?.isNativePlatform?.()

  if (typeof window !== 'undefined' && !isNative) {
    const port = window.location.port
    // 开发：Vite 5173，分享链接应指向用户可打开的 dev 地址
    if (port === '5173' || import.meta.env?.DEV) {
      const origin = window.location.origin.replace(/\/$/, '')
      return `${origin}/#/share?code=${c}`
    }
    const base = window.location.origin + (window.location.pathname || '/')
    return `${base}#/share?code=${c}`
  }

  const server = (getServerUrl() || '').replace(/\/$/, '')
  return `${server}/#/share?code=${c}`
}

/** 二维码图片 URL */
export function qrCodeImageUrl(text, size = 200) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createDataURL(Math.max(2, Math.floor(size / (qr.getModuleCount() + 8))))
}

export function shareTypeLabel(type) {
  return type === 'schedule' ? '日程' : '笔记'
}
