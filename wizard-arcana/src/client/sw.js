// The production build injects the version and precache URLs before this code.
const entries = new Set(precache);
const cachePrefix = 'wizard-arcana-';
const cacheName = cachePrefix + version;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // Revalidate stable artwork URLs even if the browser still has the previous deck.
    await cache.addAll(precache.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const asset = event.request.mode === 'navigate' && url.pathname === '/' ? '/index.html' : url.pathname;
  if (!entries.has(asset)) return;
  event.respondWith((async () => {
    try {
      const cached = await (await caches.open(cacheName)).match(asset);
      if (cached) return cached;
    } catch {
      // Storage can be unavailable in private browsing or after a quota eviction.
    }
    return fetch(event.request);
  })());
});
