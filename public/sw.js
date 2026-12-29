const CACHE_NAME = "infinity-sheets-v3";
const APP_SHELL = [
  self.registration.scope,
  new URL("manifest.webmanifest", self.registration.scope).toString(),
  new URL("icon.svg", self.registration.scope).toString()
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;

  // Always ask the network for the app document first. A cached index.html can
  // point to an older set of hashed assets and hide a newly deployed release.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(async () =>
        (await caches.match(event.request)) || (await caches.match(self.registration.scope)) || Response.error()
      )
    );
    return;
  }

  // Static, content-hashed assets can be served cache-first for offline use.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)));
        }
        return response;
      });
    })
  );
});
