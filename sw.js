// Cache first: the app opens from the device without waiting for the network.
// A new VERSION downloads in the background as a complete set, and is used from
// the next launch. `npm run stamp` sets VERSION from the contents of FILES.
const VERSION = 'c949c21fe5e4';
const CACHE = `tuner-${VERSION}`;
const FILES = [
  './', 'style.css', 'manifest.webmanifest',
  'fonts/familjen-grotesk.woff2', 'fonts/familjen-grotesk-ext.woff2', 'fonts/bodoni-moda.woff2',
  'js/app.js', 'js/audio.js', 'js/field.js', 'js/i18n.js', 'js/music.js', 'js/pitch.js', 'js/tracker.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (file) => {
      // The query keeps a CDN from answering with the previous version.
      const res = await fetch(`${file}?v=${VERSION}`, { cache: 'reload' });
      if (!res.ok) throw new Error(`${file}: ${res.status}`);
      await cache.put(file, res);
    }));
  })());
});

// Sent by the page once it has fully loaded, so one launch never mixes versions.
self.addEventListener('message', (e) => {
  if (e.data === 'activate') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tuner-') && k !== CACHE) await caches.delete(k);
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((saved) => saved ?? fetch(request)));
});
