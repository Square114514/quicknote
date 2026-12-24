import { QueryClientProvider } from '@tanstack/react-query'
import { client } from './query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initTheme } from './theme'
import './index.css'
import App from './App.jsx'

initTheme()

window.addEventListener('storage', event => {
  if (event.key === 'token' || event.key === 'server_url' || event.key === null) location.reload()
})

if (import.meta.env.PROD && 'serviceWorker' in navigator && !window.Capacitor?.isNativePlatform?.()) {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* 缓存不可用时仍可在线编辑 */ })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={client}><App /></QueryClientProvider>
  </StrictMode>,
)
