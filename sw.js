/* Rowkeep service worker: keeps the app working offline.
   It only ever handles this site's own files and never contacts another site.
   App files load network-first (revalidating past the HTTP cache), so a push
   to GitHub reaches phones on the next online open. VERSION only names the cache. */
importScripts('pins.js'); // self.ROWKEEP_PINS: SHA-256 of each pinned third-party file

const VERSION = 'rowkeep-v4';
// v2: older workers cached vendor files without checking them, so that cache is dropped.
const VENDOR = 'rowkeep-vendor-v2';
const SHELL = [
  './', 'index.html', 'app.js', 'app.css', 'theme.js', 'parse.js', 'pins.js', 'backup-crypto.js', 'manifest.webmanifest',
  'icons/favicon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'
];
// Fonts are small, so they are fetched (and checked) at install for a fully offline first launch.
const VENDOR_PRECACHE = ['vendor/fonts/space-grotesk-latin-500-normal.woff2', 'vendor/fonts/space-grotesk-latin-700-normal.woff2'];

self.addEventListener('install', (e) => {
  const vendor = caches.open(VENDOR).then((c) => Promise.all(VENDOR_PRECACHE.map((p) => {
    const href = new URL(p, self.registration.scope).href;
    return fetch(href).then((res) => checked(res, self.ROWKEEP_PINS[p])).then((res) => res.ok && c.put(href, res));
  })));
  e.waitUntil(Promise.all([caches.open(VERSION).then((c) => c.addAll(SHELL)), vendor]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // Also removes 'rowkeep-cdn', where older versions kept a copy of the text reader from jsDelivr,
  // and 'rowkeep-vendor', where they kept unchecked copies of the pinned files.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== VENDOR).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function hex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

// A pinned file is served only if its bytes match the hash in pins.js. A mismatch (a tampered or
// damaged file, or a server that sent something else) is never cached and never reaches the page.
function checked(res, want) {
  if (!res.ok) return Promise.resolve(res);
  return res.clone().arrayBuffer().then((buf) => crypto.subtle.digest('SHA-256', buf)).then((got) => {
    if (hex(got) === want) return res;
    return new Response('Rowkeep refused a file that failed its integrity check.', {
      status: 502, statusText: 'Integrity check failed', headers: { 'Content-Type': 'text/plain' }
    });
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // other sites: not ours to handle (the page blocks them anyway)

  // The pinned text reader and fonts never change at a given path (the version is in the folder
  // name), so after the first checked download they come from the cache, offline included.
  if (url.pathname.includes('/vendor/')) {
    const scope = new URL(self.registration.scope).pathname;
    const path = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : '';
    const want = self.ROWKEEP_PINS[path];
    if (!want) return; // licence files and the like: plain network, never cached
    e.respondWith(
      caches.open(VENDOR).then((c) => c.match(url.href).then((hit) => hit || fetch(req).then((res) => checked(res, want)).then((res) => {
        if (res.ok) c.put(url.href, res.clone());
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
