/*
 * AG-80: Catálogo sin conexión. A service worker that lets a buyer with a poor or no connection
 * keep browsing the stores and products it already opened or chose to save. It only READS:
 * carts, quick view and every API call always go to the network, so nothing can be bought or
 * changed offline, and prices and stock shown from a saved copy may be out of date.
 *
 * Rules (the inventory-sync rules that keep a saved copy honest):
 *  - Online, a page always comes from the network and refreshes its saved copy; the saved copy is
 *    only used when the network fails or takes more than NETWORK_TIMEOUT_MS.
 *  - A saved copy older than MAX_AGE_MS is dropped instead of shown.
 *  - Only same-origin pages of the public catalogue are saved, never /api, carts or accounts.
 *  - Cache sizes are bounded; the oldest entries go first.
 */
const VERSION = "v1";
const PAGES = `agestyles-pages-${VERSION}`;
const ASSETS = `agestyles-assets-${VERSION}`;
const FALLBACK = "/sin-conexion";
const CACHED_AT = "x-agestyles-cached-at";
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_PAGES = 150;
const MAX_ASSETS = 400;
const NETWORK_TIMEOUT_MS = 4000;
const MAX_SAVED_PAGES = 80;
const MAX_SAVED_IMAGES = 80;
const MAX_OPAQUE_IMAGES = 24;

const PAGE_PATHS = [
  /^\/$/,
  /^\/tiendas$/,
  /^\/tiendas\/[a-z0-9][a-z0-9-]*$/,
  /^\/productos\/[^/]+$/,
  /^\/novedades$/,
];

const isPagePath = (pathname) => PAGE_PATHS.some((pattern) => pattern.test(pathname));

/** Next.js adds `_rsc` to its own requests; it never belongs to the saved key. */
function pageKey(href) {
  const url = new URL(href, self.location.origin);
  url.searchParams.delete("_rsc");
  url.hash = "";
  return url.pathname + url.search;
}

/** What to do with a request: a catalogue page, a static file, an image, or nothing at all. */
function classify(request, url) {
  if (request.method !== "GET") return null;
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && (url.pathname.startsWith("/api/") || url.pathname === "/healthz")) return null;
  const accept = request.headers.get("accept") || "";
  const wantsHtml = request.mode === "navigate" || accept.includes("text/html");
  if (wantsHtml) {
    if (!sameOrigin) return null;
    return isPagePath(url.pathname) || url.pathname === FALLBACK ? "page" : "navigation";
  }
  if (sameOrigin && url.pathname.startsWith("/_next/static/")) return "static";
  if (request.destination === "font") return "static";
  if (request.destination === "image") return "image";
  return null;
}

const isExpired = (cachedAt, now) => !Number.isFinite(cachedAt) || now - cachedAt > MAX_AGE_MS;

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const request of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(request);
}

async function savePage(key, response) {
  if (!response.ok || response.type !== "basic") return false;
  if (!(response.headers.get("content-type") || "").includes("text/html")) return false;
  const headers = new Headers(response.headers);
  headers.set(CACHED_AT, String(Date.now()));
  const copy = new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  const cache = await caches.open(PAGES);
  await cache.delete(key);
  await cache.put(key, copy);
  await trim(PAGES, MAX_PAGES);
  return true;
}

async function savedPage(key) {
  const cache = await caches.open(PAGES);
  const hit = await cache.match(key);
  if (!hit) return undefined;
  if (key !== FALLBACK && isExpired(Number(hit.headers.get(CACHED_AT)), Date.now())) {
    await cache.delete(key);
    return undefined;
  }
  return hit;
}

function after(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

/** Network first. The saved copy answers only when the network fails or is too slow. */
async function pageResponse(request, keepAlive) {
  const key = pageKey(request.url);
  const network = fetch(request);
  const stored = network
    .then((response) => (key === FALLBACK ? false : savePage(key, response.clone())))
    .catch(() => false);
  keepAlive(stored);
  try {
    return await Promise.race([network, after(NETWORK_TIMEOUT_MS)]);
  } catch {
    return (await savedPage(key)) || (await savedPage(FALLBACK)) || Response.error();
  }
}

/** A page outside the catalogue (terms, cart…) is never saved; offline it shows the fallback. */
async function otherNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    return (await savedPage(FALLBACK)) || Response.error();
  }
}

async function cacheFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  // Opaque answers cost far more quota than they weigh, so they are not kept.
  if (response.ok && response.type !== "opaque") {
    await cache.put(request, response.clone());
    await trim(cacheName, max);
  }
  return response;
}

/**
 * The same photo is served in several sizes (AG-159). This is its identity whatever the size:
 * `foto__w400.webp`, `foto__w800.webp` and `foto.jpg` match, and so do the `/_next/image` widths.
 */
function photoKey(href) {
  let url = new URL(href, self.location.origin);
  if (url.pathname === "/_next/image" && url.searchParams.get("url")) {
    url = new URL(url.searchParams.get("url"), self.location.origin);
  }
  return url.origin + url.pathname.replace(/(__w\d+)?\.[a-z0-9]+$/i, "");
}

async function savedPhoto(cache, href) {
  const wanted = photoKey(href);
  const match = (await cache.keys()).find((request) => photoKey(request.url) === wanted);
  return match && cache.match(match);
}

/** Images answer from the saved copy at once and refresh it in the background. */
async function image(request, keepAlive) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  const refresh = fetch(request)
    .then(async (response) => {
      if (response.ok && response.type !== "opaque") {
        await cache.put(request, response.clone());
        await trim(ASSETS, MAX_ASSETS);
      }
      return response;
    })
    .catch(() => undefined);
  if (hit) {
    keepAlive(refresh);
    return hit;
  }
  return (await refresh) || (await savedPhoto(cache, request.url)) || Response.error();
}

const isHttpsUrl = (value) => {
  try {
    return new URL(value, self.location.origin).protocol === "https:";
  } catch {
    return false;
  }
};

/** «Guardar para ver sin conexión»: the store page, its products and their pictures. */
async function saveForOffline(source, request) {
  const pages = (Array.isArray(request.pages) ? request.pages : [])
    .filter((href) => typeof href === "string" && href.startsWith("/") && !href.startsWith("//"))
    .filter((href) => isPagePath(new URL(href, self.location.origin).pathname))
    .slice(0, MAX_SAVED_PAGES);
  const images = (Array.isArray(request.images) ? request.images : [])
    .filter((href) => typeof href === "string" && isHttpsUrl(href))
    .slice(0, MAX_SAVED_IMAGES);
  let savedPages = 0;
  let savedImages = 0;
  let opaque = 0;
  const queue = [
    ...pages.map((href) => ({ kind: "page", href })),
    ...images.map((href) => ({ kind: "image", href })),
  ];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        if (next.kind === "page") {
          const response = await fetch(next.href, { headers: { Accept: "text/html" } });
          if (await savePage(pageKey(next.href), response)) savedPages += 1;
        } else {
          const cache = await caches.open(ASSETS);
          let response = await fetch(next.href, { mode: "cors" }).catch(() => undefined);
          if (response && response.ok) {
            await cache.put(next.href, response);
            savedImages += 1;
          } else if (opaque < MAX_OPAQUE_IMAGES) {
            // The picture's host sends no CORS headers: keep a few anyway.
            opaque += 1;
            response = await fetch(next.href, { mode: "no-cors" });
            await cache.put(next.href, response);
            savedImages += 1;
          }
        }
      } catch {
        // One failed file never stops the rest.
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await trim(ASSETS, MAX_ASSETS);
  source?.postMessage({
    type: "saved",
    pages: savedPages,
    images: savedImages,
    requested: pages.length,
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const response = await fetch(FALLBACK, { headers: { Accept: "text/html" } });
        if (response.ok) {
          const cache = await caches.open(PAGES);
          await cache.put(FALLBACK, response);
        }
      } catch {
        // Installing offline: the fallback page is saved the next time.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("agestyles-") && name !== PAGES && name !== ASSETS) {
          await caches.delete(name);
        }
      }
      const cache = await caches.open(PAGES);
      for (const request of await cache.keys()) {
        const key = pageKey(request.url);
        if (key === FALLBACK) continue;
        const hit = await cache.match(request);
        if (hit && isExpired(Number(hit.headers.get(CACHED_AT)), Date.now())) {
          await cache.delete(request);
        }
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const kind = classify(request, new URL(request.url));
  if (!kind) return;
  const keepAlive = (promise) => event.waitUntil(promise);
  if (kind === "page") event.respondWith(pageResponse(request, keepAlive));
  else if (kind === "navigation") event.respondWith(otherNavigation(request));
  else if (kind === "static") event.respondWith(cacheFirst(request, ASSETS, MAX_ASSETS));
  else event.respondWith(image(request, keepAlive));
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "save") return;
  event.waitUntil(saveForOffline(event.source, data));
});

if (typeof module !== "undefined") {
  module.exports = { classify, isExpired, isPagePath, pageKey, photoKey, MAX_AGE_MS, FALLBACK };
}
