/* Hotel POS — Service Worker for Background Notifications
   Enables notifications even when the tab is not active/focused.
   Version: 2.0
*/

const CACHE_NAME = 'hotel-pos-v2';
const STATIC_ASSETS = ['/index.html', '/static/js/main.chunk.js'];

// ── Install ──────────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(STATIC_ASSETS).catch(() => {
        // Non-fatal: cache may fail in dev
      });
    })
  );
  self.skipWaiting();
});

// ── Activate ────────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// ── Fetch (network-first for API, cache for statics) ────────
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Never intercept API calls
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(event.request)
    )
  );
});

// ── Push Notification Handler ────────────────────────────────
// Called when server sends a push event (future: FCM/Web Push)
self.addEventListener('push', (event) => {
  let data = { title: 'Hotel POS', body: 'You have a new notification.' };
  try {
    data = event.data?.json() || data;
  } catch {}

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      vibrate: [200, 100, 200],
      data: data,
      actions: data.actions || [],
      tag: data.tag || 'hotel-pos-notification',
      renotify: true,
    })
  );
});

// ── Notification Click Handler ───────────────────────────────
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(clients => {
      const existing = clients.find(c => c.url.includes(targetUrl) && 'focus' in c);
      if (existing) return existing.focus();
      return self.clients.openWindow(targetUrl);
    })
  );
});

// ── Message Handler (from main thread) ──────────────────────
// The main app can post messages to trigger SW notifications.
// Use: navigator.serviceWorker.controller.postMessage({ type: 'NOTIFY', ... })
self.addEventListener('message', (event) => {
  const { type, title, body, tag, url } = event.data || {};

  if (type === 'NOTIFY') {
    self.registration.showNotification(title || 'Hotel POS', {
      body: body || '',
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      vibrate: [150, 75, 150],
      tag: tag || 'hotel-pos',
      renotify: true,
      data: { url: url || '/' },
    }).catch(() => {});
  }

  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});