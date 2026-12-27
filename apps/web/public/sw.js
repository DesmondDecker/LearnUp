// Caches the app shell only. API responses are never cached: they hold private data.
self.addEventListener("install", (e) => e.waitUntil(caches.open("shell").then((c) => c.add("/"))));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    url.port === "5173" ||
    e.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api")
  )
    return;
  // Serve the saved shell at once and refresh it in the background.
  const key = e.request.mode === "navigate" ? "/" : e.request;
  e.respondWith(
    caches.open("shell").then(async (c) => {
      const hit = await c.match(key);
      const net = fetch(e.request).then((r) => {
        if (r.ok) c.put(key, r.clone());
        return r;
      });
      if (hit) {
        e.waitUntil(net.catch(() => {}));
        return hit;
      }
      return net;
    }),
  );
});
self.addEventListener("push", (e) => {
  const d = e.data.json();
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: "/icon-192.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // Reuse an open LearnUp window if there is one.
  e.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async (list) => {
      if (!list.length) return self.clients.openWindow("/alerts");
      await list[0].focus();
      return list[0].navigate("/alerts");
    }),
  );
});
