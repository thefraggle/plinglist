const CACHE_NAME = 'plinglist-app-v0.1.22';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './favicon.svg',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './audio/pling.wav',
  './og-image.png',
  './manifest.webmanifest',
  './app/src/web-app.js',
  './app/src/store.js',
  './app/src/i18n.js',
  './app/src/config.js',
  './app/src/audio.js',
  './app/src/locales/bn.js',
  './app/src/locales/da.js',
  './app/src/locales/es.js',
  './app/src/locales/fr.js',
  './app/src/locales/hi.js',
  './app/src/locales/id.js',
  './app/src/locales/it.js',
  './app/src/locales/ja.js',
  './app/src/locales/ko.js',
  './app/src/locales/mr.js',
  './app/src/locales/nl.js',
  './app/src/locales/no.js',
  './app/src/locales/pl.js',
  './app/src/locales/pt.js',
  './app/src/locales/ru.js',
  './app/src/locales/sv.js',
  './app/src/locales/tr.js',
  './app/src/locales/uk.js',
  './app/src/locales/vi.js',
  './app/src/locales/zh-CN.js',
  './packages/core/src/index.js',
  './packages/core/src/types.js',
  './packages/core/src/hlc.js',
  './packages/core/src/views.js',
  './packages/core/src/importer/index.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          ASSETS.map((asset) =>
            fetch(new Request(asset, { cache: 'no-cache' })).then((res) => {
              if (res.ok) return cache.put(asset, res);
              return undefined;
            }),
          ),
        ),
      )
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/join/') ||
    url.pathname.startsWith('/.well-known/')
  ) {
    return;
  }
  event.respondWith(
    (async () => {
      try {
        const networkResponse = await fetch(event.request, { cache: 'no-cache' });
        if (
          networkResponse.ok &&
          !url.searchParams.has('pair') &&
          !url.searchParams.has('join') &&
          !url.searchParams.has('key')
        ) {
          const cache = await caches.open(CACHE_NAME);
          const cacheKey = url.pathname === '/' ? './' : event.request;
          void cache.put(cacheKey, networkResponse.clone());
        }
        return networkResponse;
      } catch {
        const cached = await caches.match(event.request, { ignoreSearch: true });
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          const fallback = await caches.match('./index.html');
          if (fallback) return fallback;
        }
        throw new Error('Network error and no cached response');
      }
    })(),
  );
});

self.addEventListener('push', (event) => {
  let title = 'Plinglist';
  let body = '';
  let data = {};
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed.title === 'string') title = parsed.title;
      if (parsed && typeof parsed.body === 'string') body = parsed.body;
      if (parsed && parsed.data && typeof parsed.data === 'object') data = parsed.data;
    } catch {
      body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      data,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    typeof event.notification.data?.url === 'string' && event.notification.data.url
      ? event.notification.data.url
      : './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          if (targetUrl !== './' && 'navigate' in client) {
            await client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
