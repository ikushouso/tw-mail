// 先給快取、背景更新；離線也能查
const C = "tw-mail-1";
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(["./", "app.js", "engine.js", "vendor/menpai.js", "vendor/leaflet.js", "vendor/leaflet.css", "vendor/leaflet.markercluster.js", "data/index.json"])).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(clients.claim()));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (hit) { net.catch(() => {}); return hit; }
    return net;
  }));
});
