/* Daily Hub service worker (rebuilt Dec 2026; the original sw.js was not recovered).
   Network first, falling back to the last copy saved, so the app still opens offline. */
const CACHE = "daily-hub-v2";
const CORE = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "data/manifest.json"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) {
        const copy = res.clone();
        const key = req.url.split("?")[0];
        caches.open(CACHE).then(c => c.put(key, copy));
      }
      return res;
    }).catch(() => caches.match(req.url.split("?")[0]).then(r => r || caches.match("index.html")))
  );
});

self.addEventListener("message", e => {
  if (e.data !== "precache") return;
  caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {});
});
