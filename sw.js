// Offline copy of the site. Network first, so updates show straight away when online; the cache only answers offline.
// Python (Pyodide) comes from a CDN and isn't cached, so the terminal needs internet.
const CACHE = "studyline-holiday";
const FILES = ["./", "index.html", "style.css", "app.js", "courses.js", "icon.svg", "apple-touch-icon.png", "manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(fetch(event.request)
    .then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)));
      }
      return response;
    })
    .catch(() => caches.match(event.request, { ignoreSearch: true })));
});
