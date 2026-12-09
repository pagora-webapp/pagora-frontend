const CACHE = "pagora-offline-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => key.startsWith("pagora-offline-") && key !== CACHE)
        .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" || request.mode !== "navigate") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;
    event.respondWith(fetch(request).catch(async () =>
        (await caches.match(OFFLINE, {cacheName: CACHE})) || Response.error()
    ));
});
