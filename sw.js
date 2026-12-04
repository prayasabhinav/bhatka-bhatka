const V = 'bhatka-bhatka-18';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'nsmnum.js', 'streets.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/fraunces.woff2', 'fonts/fraunces-italic.woff2', 'fonts/plex-sans.woff2', 'fonts/plex-sans-semibold.woff2', 'fonts/plex-mono.woff2'];

addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'bhatka-streets').map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', e => e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))));
