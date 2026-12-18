/* eslint-disable no-restricted-globals */
/**
 * Conservative Service Worker for Dawam V2-002 PWA shell.
 *
 * Security & privacy rule:
 * - Cache ONLY public app-shell assets (HTML, JS/CSS bundles, manifest, icons).
 * - NEVER cache /api/* (including /api/v1/auth/*), /health, or any authenticated/CSRF request.
 * - Do NOT claim or promise OS-level background sync.
 */

const SHELL_CACHE = 'dawam-shell-v2';
const PRECACHE_URLS = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

function isPublicShellRequest(request) {
  if (request.method !== 'GET') return false;

  // Never cache requests carrying auth, CSRF, or legacy actor headers.
  if (
    request.headers.has('X-Dawam-CSRF') ||
    request.headers.has('X-Dawam-Demo-Actor') ||
    request.headers.has('Authorization')
  ) {
    return false;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return false;
  }

  // Never cache API endpoints or health checks.
  if (url.pathname.startsWith('/api/') || url.pathname === '/health') {
    return false;
  }

  if (request.mode === 'navigate') {
    return true;
  }

  return (
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!isPublicShellRequest(request)) {
    return;
  }

  // Navigation: network-first with cached index.html fallback for offline shell startup.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || Response.error())),
    );
    return;
  }

  // Static shell assets: cache-first, populate on miss.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
