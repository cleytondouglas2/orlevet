const CACHE = 'orlevet-public-v4'
const offlinePage='/offline/orlevet'
const assets = ['/assets/app.css?v=3','/assets/app.js?v=3','/assets/icon.svg','/assets/icon-192.png','/assets/icon-512.png','/assets/dog.jpg',
  '/assets/fieldwork.css?v=1','/assets/fieldwork-offline.js?v=1',offlinePage]
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assets)).then(()=>self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('orlevet-public-')&&key!==CACHE)
    .map(key => caches.delete(key)))).then(()=>self.clients.claim()))
})
self.addEventListener('fetch', event => {
  const url=new URL(event.request.url)
  if (event.request.method!=='GET'||url.origin!==self.location.origin) return
  if (event.request.mode==='navigate'&&/^\/empresa\/[a-z0-9-]+\/mobilidade\/offline$/.test(url.pathname)) {
    event.respondWith(fetch(event.request).catch(()=>caches.match(offlinePage)))
    return
  }
  if (assets.includes(url.pathname+url.search)) {
    event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)))
  }
})
