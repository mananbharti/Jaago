/* Jaago service worker: shows wake-up notifications when the app is closed, and caches the app shell. */
const CACHE = 'jaago-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first for pages (so updates arrive), cache first for hashed assets and sounds.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/v1/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return r; }).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/sounds/') || url.pathname.startsWith('/icons/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })));
  }
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Jaago', body: e.data && e.data.text() }; }
  const title = d.title || 'Wake up!';
  const ringQ = () => new URLSearchParams({ ring: d.eventId, at: String(d.at || Date.now()), t: d.title || '', from: d.from || '', src: d.source || 'link', sound: d.sound || 'klaxon', m: d.useMission === false ? '0' : '1' }).toString();
  const url = d.eventId ? `/?${ringQ()}` : d.alarmId ? `/?alarm=${encodeURIComponent(d.alarmId)}&at=${d.at || Date.now()}` : '/';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || 'Open Jaago to turn off your alarm.',
    tag: d.eventId || d.alarmId || 'jaago',
    renotify: true,
    requireInteraction: true,
    vibrate: [400, 200, 400, 200, 800],
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate(url).catch(() => undefined); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
