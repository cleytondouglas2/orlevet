const CACHE = 'orlevet-public-v2'
const assets = ['/assets/app.css?v=2','/assets/app.js?v=2','/assets/icon.svg','/assets/icon-192.png','/assets/icon-512.png','/assets/dog.jpg']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assets)))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('orlevet-public-') && key !== CACHE).map(key => caches.delete(key)))))
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !assets.includes(url.pathname+url.search)) return
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)))
})
