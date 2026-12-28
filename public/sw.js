'use strict';

// Bump when the list of files below changes.
const CACHE = 'music-floaters-v2';

const APP_SHELL = [
  './',
  'style.css',
  'app.js',
  'theory.js',
  'engine.js',
  'cup.js',
  'bot.js',
  'brain.js',
  'story.js',
  'react.js',
  'stats.js',
  'scene.js',
  'sound.js',
  'music.js',
  'textures.js',
  'vendor/three.js',
  'fonts/jost.woff2',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first, so new deploys show up straight away; the cache is for playing offline.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !url.search) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./') : Response.error()))),
  );
});

// "It's your turn" in an online game. Tapping it goes back to that room.
self.addEventListener('push', (event) => {
  const { code, title, text } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body: text, tag: `turn-${code}`, renotify: true, icon: '/icons/icon-192.png', data: { code } }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { code } = event.notification.data;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(`/?room=${code}`);
    open.postMessage({ room: code });
    return open.focus();
  })());
});
