// ============================================================
// Service Worker — SMF Volunteers
// Cache-first for static assets, network-first for HTML,
// and clears ALL old caches whenever CACHE_VERSION changes.
// ============================================================
const CACHE_VERSION = "20260721-164005";

const PRECACHE = `smf-precache-${CACHE_VERSION}`;
const RUNTIME  = `smf-runtime-${CACHE_VERSION}`;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./login.html",
  "./css/design-tokens.css",
  "./css/main.css",
  "./css/navbar.css",
  "./css/cleanups.css",
  "./css/events.css",
  "./css/groups.css",
  "./css/language-selector.css",
  "./css/login.css",
  "./js/app.js",
  "./js/login.js",
  "./js/device-guard.js",
  "./js/page-loader.js",
  "./js/version-check.js",
  "./manifest.json",
  "./assets/logo.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
];

// ── Install: pre-cache critical assets ──
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

// ── Activate: delete ALL caches from previous versions ──
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== PRECACHE && name !== RUNTIME)
          .map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Message: skip waiting on manual trigger ──
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// ── Fetch strategies ──
self.addEventListener("fetch", (event) => {
  const { request } = event;

  // HTML pages → network-first (always get the latest)
  if (request.mode === "navigate" || request.destination === "document") {
    event.respondWith(
      fetch(request).catch(() => caches.match(request).then((r) => r || caches.match("./index.html")))
    );
    return;
  }

  // Static assets (CSS, JS, images, fonts) → cache-first, fallback to network
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== "basic") return response;
        const clone = response.clone();
        caches.open(RUNTIME).then((cache) => cache.put(request, clone));
        return response;
      });
    })
  );
});
