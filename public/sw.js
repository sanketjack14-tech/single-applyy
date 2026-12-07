const STATIC_CACHE = 'applyy-buddy-static-v4';
const DATA_CACHE = 'applyy-buddy-data-v4';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/offline.html',
  '/styles.css',
  '/js/app.js',
  '/js/i18n.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== DATA_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  // 1. Mutating API calls: network-only with clean offline JSON error
  if (request.method !== 'GET') {
    if (url.pathname.startsWith('/api/')) {
      event.respondWith(
        fetch(request).catch(() =>
          new Response(
            JSON.stringify({
              error: 'You appear to be offline. Reconnect to send messages or save voice drafts.'
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          )
        )
      );
    }
    return;
  }

  // 2. Read-only API calls: Network-First with Cache Fallback
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copy));
          }
          return networkRes;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) =>
              cached ||
              new Response(JSON.stringify({ error: 'Offline and no cached data yet.' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' }
              })
          )
        )
    );
    return;
  }

  // 3. Navigation & JS/CSS app code: Network-First so PWA deploys take effect immediately!
  const isAppCode = request.mode === 'navigate'
    || url.pathname === '/'
    || url.pathname.endsWith('.html')
    || url.pathname.endsWith('.js')
    || url.pathname.endsWith('.css');

  if (isAppCode) {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes.ok) {
            const copy = networkRes.clone();
            const cacheKey = request.mode === 'navigate' ? '/' : request;
            caches.open(STATIC_CACHE).then((cache) => cache.put(cacheKey, copy));
          }
          return networkRes;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('/').then((cached) => cached || caches.match('/offline.html'));
          }
          return caches.match(request);
        })
    );
    return;
  }

  // 4. Static icons/images: Cache-First with background refresh
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((networkRes) => {
          if (networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return networkRes;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
