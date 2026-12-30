/**
 * AG-162: the Catálogo website is retired; its address only forwards to Tienda, so the links and
 * QR codes the stores already shared keep working. A product or store link answers with a tiny
 * page that carries the title, photo and price (what WhatsApp and Facebook show when the link is
 * pasted) and takes the visitor to Tienda at once.
 */
import http from "node:http";
import { pathToFileURL } from "node:url";

const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 500;

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
// Inside <script>: no closing tag or HTML comment can appear in the string.
const scriptString = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

function page({ target, title, description, image }) {
  const url = escapeHtml(target);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AgeStyles">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
${image ? `<meta property="og:image" content="${escapeHtml(image)}">\n<meta name="twitter:card" content="summary_large_image">\n` : ""}<meta http-equiv="refresh" content="0; url=${url}">
<script>location.replace(${scriptString(target)})</script>
</head>
<body><p><a href="${url}">Abrir en AgeStyles</a></p></body>
</html>
`;
}

/** Visitors still have the old site's service worker: this one erases its copies and leaves. */
const RETIRED_WORKER = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) await caches.delete(name);
    await self.registration.unregister();
  })());
});
`;

const FIXED = {
  "/tiendas": "/stores",
  "/novedades": "/?filtro=novedades",
  "/privacidad": "/privacidad",
  "/terminos": "/terminos",
  "/cookies": "/cookies",
};

export function createLinks({ api, key, tienda, negocio, fetcher = fetch, now = Date.now }) {
  const cache = new Map();
  const get = async (path) => {
    const response = await fetcher(api + path, {
      headers: { "x-publishable-api-key": key },
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) throw new Error(`API ${response.status}`);
    return response.json();
  };
  async function cached(name, load) {
    const hit = cache.get(name);
    if (hit && now() - hit.at < TTL_MS) return hit.value;
    const value = await load();
    cache.set(name, { value, at: now() });
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
    return value;
  }
  const region = () => cached("region", async () => (await get("/store/regions")).regions?.[0]);

  /** Negocio's links use the handle; some older ones, the id. */
  const product = (ref) =>
    cached(`p:${ref}`, async () => {
      const zone = await region();
      const query = new URLSearchParams({
        ...(/^prod_[A-Z0-9]+$/i.test(ref) ? { id: ref } : { handle: ref }),
        limit: "1",
        fields: "id,title,description,thumbnail",
      });
      const found = (await get(`/store/products?${query}`)).products?.[0];
      if (!found) return null;
      const offers = zone
        ? await get(
            `/store/offers?${new URLSearchParams({ product_id: found.id, region_id: zone.id, fields: "+in_stock,+calculated_price", limit: "100" })}`,
          ).then(
            (result) => result.offers ?? [],
            () => [],
          )
        : [];
      const amounts = offers
        .filter((offer) => offer.in_stock !== false)
        .map((offer) => offer.calculated_price?.calculated_amount)
        .filter((amount) => typeof amount === "number");
      const price = amounts.length
        ? `${Math.min(...amounts).toLocaleString("es-ES", { minimumFractionDigits: 2 })} ${zone.currency_code.toUpperCase()}`
        : null;
      return {
        target: `${tienda}/product/${encodeURIComponent(found.id)}?${new URLSearchParams({ title: found.title })}`,
        title: price ? `${found.title} · ${price}` : found.title,
        description:
          found.description?.replace(/\s+/g, " ").trim().slice(0, 200) ||
          `Descubre ${found.title} en AgeStyles.`,
        image: found.thumbnail,
      };
    });

  const storeAt = async (handle) => {
    const query = new URLSearchParams({ handle, fields: "id,handle,name,description,logo,banner" });
    return (await get(`/store/sellers?${query}`)).sellers?.find(
      (seller) => seller.handle === handle,
    );
  };
  /** The store that had this address before the administration changed it (AG-253). */
  const renamed = async (handle) => {
    const current = await get(
      `/store/agestyles/store-address?${new URLSearchParams({ antes: handle })}`,
    ).catch((error) => {
      if (/404/.test(error.message)) return null;
      throw error;
    });
    return current && storeAt(current.handle);
  };

  const store = (handle) =>
    cached(`t:${handle}`, async () => {
      const found = (await storeAt(handle)) ?? (await renamed(handle));
      if (!found) return null;
      return {
        target: `${tienda}/?${new URLSearchParams({ filtro: "tienda", tienda: found.id, nombre: found.name })}`,
        title: `${found.name} | AgeStyles`,
        description: found.description || `Descubre los productos de ${found.name} en AgeStyles.`,
        image: found.banner || found.logo,
      };
    });

  return async function handle(request, response) {
    const send = (status, headers, body = "") => {
      response.writeHead(status, { "x-content-type-options": "nosniff", ...headers });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    // Temporary: a browser must not remember it for ever if the address gets another use.
    const go = (target) => send(302, { location: target, "cache-control": "no-cache" });
    if (request.method !== "GET" && request.method !== "HEAD")
      return send(405, { allow: "GET, HEAD" });
    let url, path;
    try {
      url = new URL(request.url, "http://enlaces");
      path = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
    } catch {
      return go(`${tienda}/`);
    }
    if (path === "/healthz") return send(200, { "content-type": "text/plain" }, "ok\n");
    if (path === "/robots.txt")
      return send(200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\n");
    if (path === "/sw.js")
      return send(
        200,
        { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" },
        RETIRED_WORKER,
      );
    if (path === "/planes") return go(`${negocio}/`);
    if (Object.hasOwn(FIXED, path)) return go(tienda + FIXED[path]);
    const link = /^\/(productos|tiendas)\/([A-Za-z0-9][A-Za-z0-9_-]{0,200})$/.exec(path);
    if (link) {
      try {
        const found = await (link[1] === "productos" ? product : store)(link[2]);
        if (found)
          return send(
            200,
            { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
            page(found),
          );
      } catch (error) {
        console.error(path, error.message);
      }
      return go(link[1] === "tiendas" ? `${tienda}/stores` : `${tienda}/`);
    }
    const q = path === "/" ? url.searchParams.get("q")?.trim().slice(0, 100) : "";
    return go(q ? `${tienda}/?${new URLSearchParams({ q })}` : `${tienda}/`);
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { MEDUSA_BACKEND_URL: api, MEDUSA_PUBLISHABLE_API_KEY: key } = process.env;
  if (!api || !key) throw new Error("Faltan MEDUSA_BACKEND_URL y MEDUSA_PUBLISHABLE_API_KEY");
  const tienda = process.env.BUYER_APP_URL || "https://tienda.eav-labs.com";
  const negocio = process.env.BUSINESS_APP_URL || "https://negocio.eav-labs.com";
  const server = http.createServer(createLinks({ api, key, tienda, negocio }));
  server.listen(3000, () => console.log("enlaces del Catálogo en 3000"));
  process.on("SIGTERM", () => server.close(() => process.exit(0)));
}
