const CACHE = "pagora-shell-__PAGORA_BUILD__";
const SHELL = "/index.html";
const OFFLINE = "/offline.html";
const ASSETS = ["__PAGORA_ASSETS__"];

self.addEventListener("install", event => {
    const assets = [SHELL, OFFLINE, ...ASSETS].map(path => new Request(path, {cache: "reload"}));
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assets)));
});

self.addEventListener("message", event => {
    if (event.data?.type === "PAGORA_ACTIVATE_UPDATE") event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => /^pagora-(shell|offline)-/.test(key) && key !== CACHE)
        .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

async function shellFallback(path) {
    const cache = await caches.open(CACHE);
    const app = /^\/(?:index\.html|(?:shelf|friends|feed)\/?|(?:read|books)\/[a-f\d-]+\/?)?$/i.test(path);
    return (await cache.match(app ? SHELL : OFFLINE)) || Response.error();
}

async function staticAsset(request) {
    const cache = await caches.open(CACHE);
    const existing = await cache.match(request);
    if (existing) return existing;
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => {});
    return response;
}

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (request.mode === "navigate" && !/^\/(?:api|auth|__pagora_offline)(?:\/|$)/.test(url.pathname)) {
        event.respondWith(fetch(request).then(response => response.status >= 500 ? shellFallback(url.pathname) : response)
            .catch(() => shellFallback(url.pathname)));
    } else if (url.pathname.startsWith("/assets/") && ["script", "style", "font", "image"].includes(request.destination)) {
        event.respondWith(staticAsset(request));
    }
});
