/* Keeps the player and engine available offline. Bump VERSION when any file here changes. */
const VERSION = 'player-8.5.2-10';
const FILES = ['./', 'index.html', 'player.js', 'fill.rpy', 'renpy-pre.js', 'renpy.js', 'renpy.wasm', 'renpy.data',
  'manifest.json', 'icon.png', 'pwa_catalog.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('player-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((hit) => hit || fetch(e.request)));
});
