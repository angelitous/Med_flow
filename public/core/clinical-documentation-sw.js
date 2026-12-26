const CACHE_NAME = "medflow-clinical-shell-v1";
const STATIC_ASSETS = [
  "/core/clinical-documentation.html",
  "/core/clinical-documentation.css",
  "/core/clinical-documentation.js",
  "/core/clinical-documentation.webmanifest",
  "/core/clinical-documentation-icon.svg",
  "/core/oidc-pkce-client.js"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("medflow-clinical-shell-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Authenticated Core endpoints and OIDC configuration are always network-only.
  if (url.pathname.startsWith("/core/v1/") ||
      url.pathname === "/core/clinical-documentation/config" ||
      url.pathname.startsWith("/oauth/") ||
      url.pathname.startsWith("/token/")) {
    return;
  }

  // Never persist OIDC authorization codes/state or arbitrary query-bearing URLs.
  if (url.search) return;

  if (!STATIC_ASSETS.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request, { cache: "no-store", credentials: "omit" });
    if (response.ok) await cache.put(request, response.clone());
    return response;
  })());
});
