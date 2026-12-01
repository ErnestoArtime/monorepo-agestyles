/* Service worker of AgeStyles Negocio: installable web app, offline page and push notices.
   Data and prices are never cached, so nothing stale is shown. */
const OFFLINE = "agestyles-offline-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE)
      .then((cache) => cache.addAll(["/offline.html", "/icons/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Only page loads are intercepted: the network answers, or the offline page does.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "AgeStyles Negocio", {
      body: message.body || "Tienes una novedad.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      lang: "es",
      tag: message.data && message.data.notification_id,
      data: message.data || {},
    }),
  );
});

// A tap opens the inbox, reusing an open window of the app when there is one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL("/notifications", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows[0];
      if (open) return open.navigate(url).then((client) => (client || open).focus());
      return self.clients.openWindow(url);
    }),
  );
});
