// Network first, so updates arrive on the next launch; the saved copy answers
// when offline or when the network takes too long.
const CACHE = 'tuner-v2';
const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'fonts/familjen-grotesk.woff2',
  'fonts/bodoni-moda.woff2',
  'js/app.js', 'js/audio.js', 'js/field.js', 'js/music.js', 'js/pitch.js', 'js/tracker.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tuner-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  const network = fetch(request, request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then(async (res) => {
    if (res.ok && !res.redirected) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  e.respondWith((async () => {
    const saved = await caches.match(key);
    if (!saved) return network;
    const slow = new Promise((r) => setTimeout(r, 1500, saved));
    return Promise.race([network.catch(() => saved), slow]);
  })());
});
