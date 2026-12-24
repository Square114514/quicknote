// 让旧版缓存优先的 worker 退出，后续由浏览器按 HTTP 缓存策略加载。
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys()
        await Promise.all(keys.filter(key => key.startsWith('quicknote-')).map(key => caches.delete(key)))
        await self.clients.claim()
        await self.registration.unregister()
    })())
})
