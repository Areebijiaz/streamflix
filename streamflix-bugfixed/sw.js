/* ================================================================
   StreamFlix — Service Worker (PWA)
   Caches app shell for offline use; network-first for TMDB images.
   ================================================================ */
'use strict';

// NOTE C FIX: Bump CACHE_NAME on every deploy so returning users always get
// fresh JS/CSS. The activate handler deletes all caches with a different name.
// JS and CSS files use stale-while-revalidate (not cache-first) so the browser
// serves cached bytes immediately but fetches an update in the background —
// the next page load gets the new version without any user action required.
const CACHE_NAME = 'streamflix-v5';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './fixes.css',
  './ui-enhancements.css',
  './data.js',
  './ui.js',
  './script.js',
  './tmdb-features.js',
  './backend.js',
  './ui-enhancements.js',
  './features-new.js',
];

// ── INSTALL: pre-cache app shell ──────────────────────────────────
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      console.log('[SW] Pre-caching app shell');
      return cache.addAll(APP_SHELL);
    }).then(() => self.skipWaiting())
  );
});

// ── ACTIVATE: remove old caches ───────────────────────────────────
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => {
          console.log('[SW] Deleting old cache:', k);
          return caches.delete(k);
        })
      )
    ).then(() => self.clients.claim())
  );
});

// ── FETCH: cache strategies ───────────────────────────────────────
self.addEventListener('fetch', e => {
  const { request } = e;
  const url = new URL(request.url);

  // TMDB images → stale-while-revalidate (show cached, update in bg)
  if (url.hostname === 'image.tmdb.org') {
    e.respondWith(staleWhileRevalidate(request));
    return;
  }

  // External APIs (TMDB API, YouTube, placehold.co) → network-first, no cache
  if (url.hostname !== self.location.hostname &&
      url.hostname !== 'localhost' &&
      !url.hostname.endsWith('127.0.0.1')) {
    e.respondWith(fetch(request).catch(() => new Response('', { status: 503 })));
    return;
  }

  // App shell / local assets → stale-while-revalidate for JS+CSS (updates propagate
  // automatically on next page load), cache-first for everything else (images, HTML)
  const isScript = url.pathname.endsWith('.js') || url.pathname.endsWith('.css');
  e.respondWith(isScript ? staleWhileRevalidate(request) : cacheFirst(request));
});

// ── Strategy: cache-first ─────────────────────────────────────────
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const networkRes = await fetch(request);
    if (networkRes.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, networkRes.clone());
    }
    return networkRes;
  } catch (_) {
    // Offline fallback: return cached index.html for navigation requests
    if (request.mode === 'navigate') {
      return caches.match('./index.html');
    }
    return new Response('Offline', { status: 503 });
  }
}

// ── Strategy: stale-while-revalidate ─────────────────────────────
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const fetchPromise = fetch(request).then(res => {
    if (res.ok) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return cached || fetchPromise;
}

// ── Push notifications (placeholder) ─────────────────────────────
self.addEventListener('push', e => {
  const data = e.data?.json() || { title: 'StreamFlix', body: 'New content available!' };
  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-72.png',
    })
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.openWindow('/'));
});
