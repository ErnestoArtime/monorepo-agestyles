/* Service worker of AgeStyles Negocio: installable web app, opening without connection and push
   notices. Only the app itself is kept, so the till opens without connection (AG-226); answers of
   the API are never cached here. */
const CACHE = "agestyles-app-v2";
const SHELL = "/index.html";

/** Keeps the page together with its scripts and styles: without all of them it would not open. */
async function keepShell(html) {
  const cache = await caches.open(CACHE);
  const files = [
    ...new Set([...html.matchAll(/(?:src|href)="(\/_expo\/[^"]+)"/g)].map((match) => match[1])),
  ];
  if (!files.length) return;
  const missing = [];
  for (const file of files) if (!(await cache.match(file))) missing.push(file);
  await cache.addAll(missing);
  await cache.put(
    SHELL,
    new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }),
  );
  // What belonged to earlier versions.
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/_expo/") && !files.includes(pathname)) await cache.delete(request);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(["/offline.html", "/icons/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      // The page that installed this was loaded before it could be kept.
      .then(() => fetch(SHELL))
      .then(async (response) => response.ok && keepShell(await response.text()))
      .catch(() => undefined),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin) return;
  // Page loads: the network answers, or the app kept here does. /vender/ is not the app.
  if (request.mode === "navigate") {
    const app = !pathname.startsWith("/vender");
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (app && response.ok) {
            const copy = response.clone();
            event.waitUntil(
              copy
                .text()
                .then(keepShell)
                .catch(() => undefined),
            );
          }
          return response;
        })
        .catch(
          async () => (app && (await caches.match(SHELL))) || (await caches.match("/offline.html")),
        ),
    );
    return;
  }
  // The name of these files changes with their content, so a kept one is always right.
  if (pathname.startsWith("/_expo/")) {
    event.respondWith(caches.match(request).then((kept) => kept || fetch(request)));
  }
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

// A tap opens the inbox of the store it is about, reusing an open window of the app when there is one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const page = new URL("/notifications", self.location.origin);
  const store = event.notification.data && event.notification.data.seller_id;
  if (store) page.searchParams.set("tienda", store);
  const url = page.href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows[0];
      if (open) return open.navigate(url).then((client) => (client || open).focus());
      return self.clients.openWindow(url);
    }),
  );
});
