// 程式與頁面：先上網拿最新，沒網路才用快取。資料：先給快取，背景更新。
const C = "tw-mail-4";
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(["./", "app.js", "engine.js", "vendor/menpai.js", "vendor/leaflet.js", "vendor/leaflet.css", "data/index.json"])).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("tw-mail-") && x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.endsWith("/version.txt")) return;
  e.respondWith(caches.open(C).then(async c => {
    const old = () => c.match(e.request, { ignoreSearch: true });
    const net = () => fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (/\/(data|vendor)\//.test(u.pathname)) { const hit = await old(); if (hit) { net().catch(() => {}); return hit; } return net(); }
    // no-cache：每次都跟伺服器確認，不吃 GitHub 的 10 分鐘快取。舊版號的檔案一併清掉
    return fetch(e.request, { cache: "no-cache" }).then(async r => { if (r.ok) { const k = r.clone(); await c.delete(e.request, { ignoreSearch: true }); await c.put(e.request, k); } return r; }).catch(async err => (await old()) || Promise.reject(err));
  }));
});
