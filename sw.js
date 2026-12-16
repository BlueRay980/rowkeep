/* Rowkeep service worker: keeps the app working offline.
   It only ever handles this site's own files and never contacts another site.
   App files load network-first (revalidating past the HTTP cache), so a push
   to GitHub reaches phones on the next online open. VERSION only names the cache. */
const VERSION = 'rowkeep-v2';
const VENDOR = 'rowkeep-vendor';
const SHELL = [
  './', 'index.html', 'app.js', 'app.css', 'theme.js', 'parse.js', 'manifest.webmanifest',
  'icons/favicon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/fonts/space-grotesk-latin-500-normal.woff2', 'vendor/fonts/space-grotesk-latin-700-normal.woff2'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // Also removes 'rowkeep-cdn', where older versions kept a copy of the text reader from jsDelivr.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== VENDOR).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // other sites: not ours to handle (the page blocks them anyway)

  // The pinned text reader and fonts never change at a given path (the version is in the folder
  // name), so after the first download they come from the cache, offline included.
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(
      caches.open(VENDOR).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      })))
    );
    return;
  }

  // App files: try the network first so updates show up, fall back to the cache offline.
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
