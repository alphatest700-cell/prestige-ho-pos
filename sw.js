/* Prestige Bikes — Head Office phone app service worker.
   Cache-first for every app file so the app runs offline. Bump CACHE on every release:
   the new worker precaches, skips waiting, deletes its OWN old caches, and the page offers a reload.
   The branch app lives on the same origin (github.io), so only 'ho-phone-*' caches are ever touched here,
   and every fetched app file is put back in the cache (self-heals if another app clears it). */
const PREFIX = 'ho-phone-';
const CACHE = PREFIX + 'v2';
const FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/app.css',
  './js/store.js',
  './js/pdf.js',
  './js/server.js',
  './js/sync.js',
  './js/app.js',
  './vendor/xlsx.full.min.js',
  './vendor/pdf-lib.min.js',
  './img/icon-192.png',
  './img/icon-512.png',
  './img/logo.png',
  './img/logo-day.png',
  './img/logo_doc.jpg',
  './img/logo_invoice.jpg',
  './templates/PDI.pdf',
  './templates/sale_agreement.pdf',
  './templates/distribution_agreement.pdf',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((u) => new Request(u, {cache: 'reload'}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;  // GitHub API etc. go to the network
  e.respondWith(
    caches.match(req, {ignoreSearch: true, cacheName: CACHE}).then((hit) =>
      hit || fetch(req).then((res) => {
        if (res.ok && new URL(req.url).pathname.startsWith(new URL('./', self.registration.scope).pathname)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch((err) => {
        if (req.mode === 'navigate') return caches.match('./index.html', {cacheName: CACHE});
        throw err;
      })
    )
  );
});
