// App shell cache: network first for pages, cache first for hashed assets and stickers.
const PRECACHE = [];
const CACHE = 'stance-dev';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png', ...PRECACHE])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request)
        .then((r) => {
          if (r.ok && r.type === 'basic' && (r.headers.get('content-type') || '').includes('text/html')) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put('/', copy));
          }
          return r;
        })
        .catch(() => caches.match('/', { ignoreVary: true }))
    );
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      // ignoreVary: code-split chunks are requested with an Origin header the precache request lacked.
      caches.match(request, { ignoreVary: true }).then(
        (hit) =>
          hit ||
          fetch(request).then((r) => {
            if (r.ok) {
              const copy = r.clone();
              caches.open(CACHE).then((c) => c.put(request, copy));
            }
            return r;
          })
      )
    );
  }
});
