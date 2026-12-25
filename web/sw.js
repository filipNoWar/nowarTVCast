/* Service Worker — NowarttCast: arranque instantáneo */
const CACHE = "nowarttcast-v1";
const ASSETS = ["/", "/style.css", "/app.js", "/manifest.json", "/icon-180.png",
  "/logos/netflix.svg", "/logos/youtube.svg", "/logos/prime.svg",
  "/logos/disney.svg", "/logos/ytmusic.svg", "/logos/crunchyroll.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) =>
    Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // API: siempre red, sin caché
  if (url.pathname.startsWith("/api/")) return;
  // estáticos: caché primero, actualiza en segundo plano
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
