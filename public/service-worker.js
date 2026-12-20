importScripts("/dist/cache.js");
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(self.version)
      .then((c) => c.addAll(self.shell))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("coco-") && k !== self.version)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    url.origin !== location.origin ||
    e.request.method !== "GET" ||
    url.search ||
    !self.shell.includes(url.pathname)
  )
    return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
