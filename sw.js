// Offline support: cache the app shell, serve it cache-first and refresh it
// in the background. The smart-select model is cached the first time it is
// used (not pre-downloaded). Bump VERSION when files change to force a clean update.
const VERSION = 'leggo-v6';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/colors.js', 'js/imaging.js', 'js/model3d.js', 'js/mosaic.js',
  'js/parts.js', 'js/render2d.js', 'js/sample.js', 'js/smartselect.js', 'js/minecraft.js', 'js/viewer3d.js',
  'vendor/three.module.min.js', 'vendor/OrbitControls.js', 'vendor/BufferGeometryUtils.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      // the ~20 MB smart-select model never changes: don't re-download it
      if (cached && e.request.url.includes('/vendor/mediapipe/')) return cached;
      const network = fetch(e.request)
        .then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; })
        .catch(() => cached);
      return cached || network;
    })
  );
});
