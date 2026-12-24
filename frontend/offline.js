// 只允许应用外壳进入缓存，不能缓存附件、API、分享响应或后台页面。
const name = 'quicknote-shell-__BUILD_ID__'
const shell = ['/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png', ...self.assets]
self.addEventListener('install', event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(shell)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('quicknote-') && key !== name) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!shell.includes(path)) return
  event.respondWith((async () => {
    const cache = await caches.open(name)
    try {
      const response = await fetch(request)
      if (response.ok && !response.redirected) await cache.put(path,response.clone()).catch(() => {})
      return response
    } catch (error) {
      const cached = await cache.match(path)
      if (!cached) throw error
      return cached
    }
  })())
})
