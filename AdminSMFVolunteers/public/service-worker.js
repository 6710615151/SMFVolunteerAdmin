const CACHE_VERSION = "20260721-140533";
const CACHE_NAME = "smf-admin-" + CACHE_VERSION;

const PRECACHE_URLS = [
  "/css/auth.css",
  "/css/dashboard.css",
  "/css/home.css",
  "/css/main.css",
  "/css/beach.css",
  "/css/dialog.css",
  "/css/group.css",
  "/css/manageEvent.css",
  "/css/manageRole.css",
  "/css/translation.css",
  "/css/users.css",
  "/css/wizard.css",
  "/manifest.json",
  "/icons/icon.svg",
  "/function/adminApp.js",
  "/function/monsoon.js",
  "/function/manageRank.js",
  "/function/manageRole.js",
  "/function/translation/dashboard.js",
  "/function/translation/scanner.js",
  "/function/translation/translationService.js",
  "/function/translation/categoryRegistry.js",
  "/function/translation/languagesPage.js",
  "/pages/monsoon.html",
  "/pages/translationDashboard.html",
  "/pages/manageRank.html",
  "/pages/manageRole.html",
  "/languages.html",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request, { redirect: "follow" }).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, clone);
          });
        }
        return response;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
