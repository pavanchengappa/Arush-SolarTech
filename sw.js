/* ============================================================
 *  Arush SolarTech — Service Worker (sw.js)
 *  Strategy: Cache-First for assets, Network-First for HTML
 *  Must live at the root so its scope covers the entire site.
 * ============================================================ */

'use strict';

const CACHE_NAME = 'arush-solar-v1';

/* Assets to precache on install */
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/services.html',
  '/projects.html',
  '/about.html',
  '/404.html',
  '/assets/css/design-system.css',
  '/assets/css/components.css',
  '/assets/css/animations.css',
  '/assets/js/main.js',
  '/assets/js/nav.js',
  '/assets/js/animations.js',
  '/assets/js/testimonials.js',
  '/assets/js/filter.js',
  '/assets/js/form.js',
  '/manifest.json'
];

/* File extensions treated as cacheable assets (Cache-First) */
const ASSET_EXTENSIONS = /\.(css|js|woff2?|ttf|otf|eot|png|jpg|jpeg|webp|avif|svg|ico|gif)(\?.*)?$/i;


/* ============================================================
 *  INSTALL — Precache all listed URLs, skip waiting
 * ============================================================ */
self.addEventListener('install', function (event) {
  console.info('[SW] Installing cache:', CACHE_NAME);

  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        /* addAll is atomic — if any URL fails, install fails.
           Use individual add() calls to be resilient to missing files. */
        const promises = PRECACHE_URLS.map(function (url) {
          return cache.add(url).catch(function (err) {
            console.warn('[SW] Failed to precache:', url, err.message);
          });
        });
        return Promise.all(promises);
      })
      .then(function () {
        console.info('[SW] Precache complete. Calling skipWaiting().');
        return self.skipWaiting();
      })
  );
});


/* ============================================================
 *  ACTIVATE — Delete stale caches, claim all open clients
 * ============================================================ */
self.addEventListener('activate', function (event) {
  console.info('[SW] Activating:', CACHE_NAME);

  event.waitUntil(
    caches.keys()
      .then(function (cacheNames) {
        return Promise.all(
          cacheNames
            .filter(function (name) { return name !== CACHE_NAME; })
            .map(function (name) {
              console.info('[SW] Deleting old cache:', name);
              return caches.delete(name);
            })
        );
      })
      .then(function () {
        console.info('[SW] Claiming clients.');
        return self.clients.claim();
      })
  );
});


/* ============================================================
 *  FETCH — Route requests to the correct strategy
 * ============================================================ */
self.addEventListener('fetch', function (event) {
  const req = event.request;
  const url = new URL(req.url);

  /* ── Skip non-GET and non-http(s) requests ─────────────── */
  if (req.method !== 'GET') return;
  if (!url.protocol.startsWith('http')) return;

  /* ── Skip chrome-extension and devtools URLs ───────────── */
  if (url.protocol === 'chrome-extension:') return;
  if (url.hostname !== self.location.hostname) {
    /* Cross-origin requests (e.g. Google Fonts) — network only */
    return;
  }

  /* ── Route based on request type ───────────────────────── */
  if (req.mode === 'navigate') {
    /* Navigation (HTML pages) → Network-First */
    event.respondWith(networkFirst(req));
  } else if (ASSET_EXTENSIONS.test(url.pathname)) {
    /* Static assets (CSS, JS, images, fonts) → Cache-First */
    event.respondWith(cacheFirst(req));
  }
  /* All other requests: fall through to browser default */
});


/* ============================================================
 *  STRATEGY: Network-First
 *  Try network → fall back to cache → fall back to /404.html
 * ============================================================ */
function networkFirst(req) {
  return fetch(req)
    .then(function (networkResponse) {
      /* Clone before consuming — responses are single-use streams */
      const cloned = networkResponse.clone();

      caches.open(CACHE_NAME).then(function (cache) {
        cache.put(req, cloned);
      });

      return networkResponse;
    })
    .catch(function () {
      /* Network failed — try cache */
      return caches.match(req)
        .then(function (cached) {
          if (cached) {
            console.info('[SW] Network-first: served from cache:', req.url);
            return cached;
          }

          /* Cache also missed — serve offline fallback page */
          console.warn('[SW] Network and cache both failed. Serving /404.html');
          return caches.match('/404.html');
        });
    });
}


/* ============================================================
 *  STRATEGY: Cache-First
 *  Try cache → fetch network → store in cache → return
 * ============================================================ */
function cacheFirst(req) {
  return caches.match(req)
    .then(function (cached) {
      if (cached) {
        return cached;
      }

      /* Not in cache — fetch from network and store */
      return fetch(req)
        .then(function (networkResponse) {
          /* Only cache valid responses */
          if (
            !networkResponse ||
            networkResponse.status !== 200 ||
            networkResponse.type === 'error'
          ) {
            return networkResponse;
          }

          const cloned = networkResponse.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, cloned);
          });

          return networkResponse;
        })
        .catch(function (err) {
          console.warn('[SW] Cache-first fetch failed:', req.url, err.message);
          /* Return nothing — browser will show its own network error */
        });
    });
}


/* ============================================================
 *  MESSAGE — Handle SKIP_WAITING for instant update flow
 *
 *  Call from the page:
 *    navigator.serviceWorker.controller.postMessage({ type: 'SKIP_WAITING' })
 *  Then reload the page to activate the new SW immediately.
 * ============================================================ */
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    console.info('[SW] SKIP_WAITING received — activating new worker.');
    self.skipWaiting();
  }
});
