/* PITCHQUANT service worker.
 * - App shell (HTML/JS/CSS/icons) is NETWORK-FIRST so a new deployment is always picked up when online;
 *   the cache is only an offline fallback.
 * - User data (predictions/history) lives in localStorage, never in this cache, so it can never be stale.
 * - Cross-origin requests (fonts, Supabase API) are not touched.
 * __BUILD__ is replaced at build time so every deployment gets a fresh cache name. */
const VERSION = '__BUILD__';
const CACHE = 'pitchquant-' + VERSION;
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', 'index.html', 'app.js', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png']).catch(() => {}))); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pitchquant-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
