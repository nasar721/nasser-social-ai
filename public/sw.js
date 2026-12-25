const CACHE_NAME = 'nasser-social-shell-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg'];
const PRIVATE_PATHS = ['/api/', '/auth/', '/functions/', '/rest/v1/', '/storage/', '/realtime/'];

function isPrivateOrUncacheable(response) {
  const cacheControl = response.headers.get('Cache-Control') || '';
  return /(?:^|,)\s*(?:private|no-store)\b/i.test(cacheControl);
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('nasser-social-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (PRIVATE_PATHS.some((path) => url.pathname.startsWith(path))) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match('/')) || Response.error();
      })
    );
    return;
  }

  // Vite's fingerprinted production assets only; never cache arbitrary images,
  // user uploads, API responses, or responses marked private/no-store.
  if (url.pathname.startsWith('/assets/') &&
      ['script', 'style', 'font'].includes(request.destination)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok && !isPrivateOrUncacheable(response)) {
        await cache.put(request, response.clone());
      }
      return response;
    })());
  }
});
