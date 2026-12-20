/* eslint-disable no-restricted-globals */
/**
 * Conservative Service Worker for Dawam V4-002 PWA shell.
 *
 * Security & privacy rules (r2):
 * - Cache ONLY public app-shell assets (HTML, JS/CSS bundles, manifest, icons).
 * - NEVER cache /api, /api/* (including auth and HR), /health, or any authenticated/CSRF/HR-context request.
 * - Read ONLY from this worker's own named cache via cache.match (never global caches.match).
 * - Delete ONLY obsolete V4 version-prefixed cache keys (never delete V1/V2 or unrelated caches).
 * - Complete async cache writes via event.waitUntil with bounded error handling.
 * - Offline cold app-shell start is not guaranteed; fail-closed remains authoritative.
 */

const SHELL_CACHE_PREFIX = 'dawam-shell-v4';
const SHELL_CACHE = 'dawam-shell-v4';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

function isObsoleteOwnCache(cacheName) {
  return cacheName.startsWith(`${SHELL_CACHE_PREFIX}-`) && cacheName !== SHELL_CACHE;
}

function safeCachePut(cacheKey, response) {
  return caches
    .open(SHELL_CACHE)
    .then((cache) => cache.put(cacheKey, response))
    .catch(() => undefined);
}

function matchOwnCache(requestOrUrl) {
  return caches
    .open(SHELL_CACHE)
    .then((cache) => cache.match(requestOrUrl))
    .catch(() => undefined);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => isObsoleteOwnCache(k)).map((k) => caches.delete(k))),
      )
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  );
});

function isPublicShellRequest(request) {
  if (request.method !== 'GET') return false;

  // Never cache requests carrying auth, CSRF, HR context, or legacy actor headers.
  if (
    request.headers.has('X-Dawam-CSRF') ||
    request.headers.has('X-Dawam-HR-Context') ||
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
  if (url.pathname === '/api' || url.pathname.startsWith('/api/') || url.pathname === '/health') {
    return false;
  }

  if (request.mode === 'navigate') {
    // Only allow root/index shell navigations; never treat arbitrary subpaths as cached protected content.
    return url.pathname === '/' || url.pathname === '/index.html';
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

  // Navigation: network-first with own-cache index.html fallback for public shell startup.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            event.waitUntil(safeCachePut('/index.html', copy));
          }
          return response;
        })
        .catch(() => matchOwnCache('/index.html').then((cached) => cached || Response.error())),
    );
    return;
  }

  // Static public shell assets: own-cache first, populate on miss via waitUntil.
  event.respondWith(
    matchOwnCache(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          event.waitUntil(safeCachePut(request, copy));
        }
        return response;
      });
    }),
  );
});
