import { createServer, request } from "node:http";
import { isIP } from "node:net";

// Defaults serve the seller lab. Production runs the same gateway with
// GATEWAY_PREFIX/GATEWAY_PORT/UPSTREAM_PORT/ALLOWED_ORIGINS set by its compose service.
const prefix = process.env.GATEWAY_PREFIX ?? "/agestyles-seller";
const listenPort = Number(process.env.GATEWAY_PORT ?? 19183);
const upstreamPort = Number(process.env.UPSTREAM_PORT ?? 19081);
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ?? "https://negocio.eav-labs.com")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
if (!/^(\/[a-z0-9-]+)?$/.test(prefix) || !listenPort || !upstreamPort) {
  throw new Error("Invalid gateway configuration");
}
// Requests per minute (AG-236). Many phones in Cuba go out through the same address, so counting
// only by address made strangers use up each other's allowance: each session has its own, and the
// address only stops a flood. Counters are per process; there is one replica of each gateway.
const SESSION_LIMIT = 300;
const ADDRESS_LIMIT = 3000;
const clientRequests = new Map();

function overLimit(client, authorization) {
  const buckets = [[client, ADDRESS_LIMIT]];
  // The end of a token is its signature: enough to tell sessions apart without keeping them. It
  // goes first, so a session that is stopped does not go on using up the address of the others.
  if (authorization) buckets.unshift([`${client} ${authorization.slice(-32)}`, SESSION_LIMIT]);
  for (const [key, limit] of buckets) {
    const count = (clientRequests.get(key) ?? 0) + 1;
    clientRequests.set(key, count);
    if (count <= limit) continue;
    // Once a minute for each one, so a flood does not fill the log too.
    if (count === limit + 1)
      console.warn(
        JSON.stringify({
          event: "rate_limited",
          ip: client,
          by: limit === ADDRESS_LIMIT ? "address" : "session",
          at: new Date().toISOString(),
        }),
      );
    return true;
  }
  return false;
}

const authAttempts = new Map();
// Password-reset requests (AG-19): a tighter per-IP bucket than sign-in, so the emailed
// link cannot be used to spam an inbox or to guess reset tokens.
const resetAttempts = new Map();

const reset = setInterval(() => {
  clientRequests.clear();
  authAttempts.clear();
  resetAttempts.clear();
}, 60_000);
reset.unref();

// Sent on every gateway response, including errors and proxied ones (P1 hardening).
const securityHeaders = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

// Failed sign-ins, without request bodies or credentials: IP, path and upstream status only.
function logFailedLogin(client, path, status) {
  console.warn(
    JSON.stringify({
      event: "failed_login",
      ip: client,
      path,
      status,
      at: new Date().toISOString(),
    }),
  );
}

/** One file of a store's catalogue: the only route with a large body and time to send it. */
const CATALOG_UPLOAD = /^\/vendor\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+\/files$/i;

const rules = [
  ["POST", /^\/business-session\/member\/(start|renew|end)$/],
  ["POST", /^\/auth\/member\/emailpass$/],
  ["POST", /^\/auth\/customer\/emailpass$/],
  // Accept an invitation to a store's team (AG-202): the invitation itself is the permission.
  ["POST", /^\/auth\/member\/emailpass\/register$/],
  ["POST", /^\/vendor\/members\/invites\/accept$/],
  // Choose a new password from the emailed link (AG-19); the token travels as a bearer.
  ["POST", /^\/auth\/(member|customer)\/emailpass\/(reset-password|update)$/],
  ["GET", /^\/store\/regions$/],
  ["GET", /^\/store\/products$/],
  ["GET", /^\/store\/offers$/],
  ["POST", /^\/store\/carts$/],
  ["GET POST", /^\/store\/carts\/[a-z0-9_-]+$/i],
  ["POST", /^\/store\/carts\/[a-z0-9_-]+\/line-items$/i],
  ["POST", /^\/store\/carts\/[a-z0-9_-]+\/transfer$/i],
  ["GET", /^\/store\/customers\/me$/],
  // Notifications of the buyer mode (AG-19).
  ["GET", /^\/store\/agestyles\/notifications$/],
  ["POST", /^\/store\/agestyles\/notifications\/read$/],
  ["POST", /^\/store\/agestyles\/devices$/],
  ["DELETE", /^\/store\/agestyles\/devices\/adevice_[a-z0-9]+$/i],
  ["GET POST", /^\/store\/agestyles\/notification-preferences$/],
  ["POST", /^\/store\/order-quotes$/],
  ["POST", /^\/store\/order-quotes\/[a-z0-9_-]+\/accept$/i],
  ["GET", /^\/vendor\/sellers$/],
  ["GET POST", /^\/vendor\/sellers\/me$/],
  [
    "GET POST",
    /^\/vendor\/agestyles\/(store-home|store-sections|store-info|category-requests|delivery|home-delivery|sales-mode|coupons|referrals|store-template|subdomain|currency|cup-prices)$/,
  ],
  // «Cómo te pagan» (AG-257): only who runs the store, checked by the API.
  ["GET POST", /^\/vendor\/agestyles\/payment-details$/],
  // «Cerrada por ahora» (AG-257).
  ["GET POST", /^\/vendor\/agestyles\/store-closure$/],
  // «Mi cuenta» (AG-257); the two that ask for the password count as sign-in attempts below.
  ["POST", /^\/vendor\/agestyles\/my-account(\/(password|sessions))?$/],
  ["POST", /^\/vendor\/agestyles\/store-name$/],
  // «Trae tu catálogo» (AG-223): the request, its files one by one, and the conversation.
  ["GET POST", /^\/vendor\/agestyles\/catalog-requests$/],
  ["POST", CATALOG_UPLOAD],
  [
    "GET DELETE",
    /^\/vendor\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+\/files\/ctfile_[a-z0-9]+$/i,
  ],
  ["POST", /^\/vendor\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+\/(send|reply|cancel)$/i],
  ["GET", /^\/vendor\/agestyles\/analytics$/],
  // What the store's plan includes (AG-82); every module route is also checked by the API.
  ["GET", /^\/vendor\/agestyles\/plan$/],
  // «Ya pagué» and products to keep visible (AG-82); managers only, checked by the API.
  ["POST", /^\/vendor\/agestyles\/plan\/(payments|keep)$/],
  // Product form (AG-42): marketplace categories, sizes and brands to choose from.
  ["GET", /^\/vendor\/product-categories$/],
  ["GET", /^\/vendor\/product-attributes$/],
  ["GET POST", /^\/vendor\/agestyles\/brands$/],
  // Colours of the shared list for a new product (AG-250).
  ["GET", /^\/vendor\/agestyles\/colors$/],
  ["POST", /^\/vendor\/sellers\/select$/],
  ["GET", /^\/vendor\/members\/me$/],
  // One rule per path: the first path match decides, so GET and POST must share it.
  ["GET POST", /^\/vendor\/products$/],
  ["POST", /^\/vendor\/agestyles\/products$/],
  // Product photos (AG-26): Mercur's multipart upload, gated by products/store edit rights.
  ["POST", /^\/vendor\/uploads$/],
  // AI Studio (AG-27): status, copy drafts and background removal; owner-only on the server.
  ["GET", /^\/vendor\/agestyles\/ai-studio$/],
  // Web research with sources (AG-38), characteristic suggestions (AG-127), products from photos
  // and the text to announce them (AG-228).
  [
    "POST",
    /^\/vendor\/agestyles\/ai-studio\/(describe|remove-background|research|specifications|photo-product|announce)$/,
  ],
  // Family fields of a category for «Nuevo producto» (AG-124).
  ["GET", /^\/vendor\/agestyles\/catalog-family$/],
  ["GET", /^\/vendor\/(orders|inventory-items)$/],
  ["GET", /^\/vendor\/orders\/order_[a-z0-9_-]+$/i],
  // The list with its filters, its counts and its CSV (AG-251).
  ["GET", /^\/vendor\/agestyles\/orders(?:\/(?:summary|export))?$/],
  // The orders a suspended store still has to finish (AG-253); the API checks who and which.
  ["GET", /^\/vendor\/agestyles\/closing-orders$/],
  ["POST", /^\/vendor\/agestyles\/closing-orders\/order_[a-z0-9]+\/(advance|cancel|collect)$/i],
  // State of the manual payments of the store's orders (AG-179).
  ["GET", /^\/vendor\/agestyles\/order-payments$/],
  ["GET", /^\/vendor\/agestyles\/order-payments\/mpay_[a-z0-9_-]+\/receipt$/i],
  ["POST", /^\/vendor\/agestyles\/order-payments\/mpay_[a-z0-9_-]+\/reject$/i],
  ["GET", /^\/vendor\/stock-locations$/],
  ["GET POST", /^\/vendor\/agestyles\/pos$/],
  [
    "POST",
    /^\/vendor\/agestyles\/orders\/order_[a-z0-9_-]+\/(?:fulfillments|cancel|collect|void-payment|items|address)$/i,
  ],
  ["GET POST", /^\/vendor\/agestyles\/orders\/order_[a-z0-9_-]+\/note$/i],
  ["GET POST", /^\/vendor\/products\/[a-z0-9_-]+$/i],
  ["GET POST", /^\/vendor\/products\/[a-z0-9_-]+\/variants$/i],
  ["POST DELETE", /^\/vendor\/products\/[a-z0-9_-]+\/variants\/[a-z0-9_-]+$/i],
  // Stock changes go through the movement history (AG-03); the direct
  // location-level write is not exposed so nothing bypasses the history.
  // Características del producto según la familia de su categoría (AG-28); la API valida la propiedad.
  ["GET POST", /^\/vendor\/agestyles\/products\/prod_[A-Za-z0-9]+\/specifications$/],
  // Everything edited on the product sheet in one request (AG-177).
  ["GET POST", /^\/vendor\/agestyles\/products\/prod_[A-Za-z0-9]+\/changes$/],
  // Sales with dates and quantity prices (AG-225); the same rights as changing a price.
  ["GET", /^\/vendor\/agestyles\/discounts$/],
  ["GET POST", /^\/vendor\/agestyles\/products\/prod_[A-Za-z0-9]+\/discounts$/],
  // «Foto con precio» (AG-227): a JPEG made on the spot, only of the store's own offers.
  ["GET", /^\/vendor\/agestyles\/products\/prod_[A-Za-z0-9]+\/photo$/],
  // Buyers of the store with its private notes (AG-227); a phone in digits or a customer id.
  ["GET POST", /^\/vendor\/agestyles\/customers$/],
  ["GET", /^\/vendor\/agestyles\/customers\/export$/],
  ["GET POST DELETE", /^\/vendor\/agestyles\/customers\/(\d{9,15}|cus_[a-z0-9]+)$/i],
  // Sold-out products of the store kept on show, and who waits for them (AG-184).
  ["GET POST", /^\/vendor\/agestyles\/restock-alerts$/],
  // «Guía de tallas» (AG-256); who runs the store writes it, checked by the API.
  ["GET POST", /^\/vendor\/agestyles\/size-guides$/],
  ["GET POST", /^\/vendor\/agestyles\/procurement$/],
  ["GET POST", /^\/vendor\/agestyles\/inventory-movements$/],
  ["GET", /^\/vendor\/agestyles\/inventory-movements\/export$/],
  // Sales agents and commissions (AG-06); authorization is enforced by the API.
  ["GET POST", /^\/vendor\/agestyles\/sales-agents$/],
  ["POST", /^\/vendor\/agestyles\/sales-agents\/sagent_[a-z0-9]+$/i],
  ["GET POST", /^\/vendor\/agestyles\/commission-rules$/],
  ["DELETE", /^\/vendor\/agestyles\/commission-rules\/crule_[a-z0-9]+$/i],
  ["GET POST", /^\/vendor\/agestyles\/agent-sales$/],
  ["GET", /^\/vendor\/agestyles\/commissions\/(balance|balances|report)$/],
  ["GET", /^\/vendor\/agestyles\/agent-sales\/export$/],
  ["POST", /^\/vendor\/agestyles\/agent-sales\/asale_[a-z0-9]+\/reverse$/i],
  ["GET POST", /^\/vendor\/agestyles\/commission-withdrawals$/],
  // Manual sales and what was sold today, in any plan (AG-252).
  ["GET", /^\/vendor\/agestyles\/sales-summary$/],
  ["GET", /^\/vendor\/agestyles\/manual-sales(?:\/asale_[a-z0-9]+)?$/i],
  ["POST", /^\/vendor\/agestyles\/manual-sales\/asale_[a-z0-9]+\/cancel$/i],
  ["POST", /^\/vendor\/agestyles\/commission-withdrawals\/cwdraw_[a-z0-9]+$/i],
  // Reviews (AG-224): read, answer and report. Hiding one belongs to the administration.
  ["GET", /^\/vendor\/agestyles\/reviews$/],
  ["POST", /^\/vendor\/agestyles\/reviews\/rev_[a-z0-9]+\/(reply|report)$/i],
  // Notifications of the selected store (AG-19); authorization is enforced by the API.
  ["GET", /^\/vendor\/agestyles\/notifications$/],
  ["POST", /^\/vendor\/agestyles\/notifications\/read$/],
  // How many each store of the person has unread (AG-257).
  ["GET", /^\/vendor\/agestyles\/notifications\/unread$/],
  ["POST", /^\/vendor\/agestyles\/devices$/],
  ["DELETE", /^\/vendor\/agestyles\/devices\/adevice_[a-z0-9]+$/i],
  ["GET POST", /^\/vendor\/agestyles\/notification-preferences$/],
  ["GET POST", /^\/vendor\/agestyles\/stock-alert$/],
  ["GET POST", /^\/vendor\/sellers\/sel_[a-z0-9]+\/members$/i],
  // Before the rule for one member, which would also match it.
  ["GET", /^\/vendor\/sellers\/sel_[a-z0-9]+\/members\/invites$/i],
  ["POST DELETE", /^\/vendor\/sellers\/sel_[a-z0-9]+\/members\/[a-z0-9_-]+$/i],
  // Send again or withdraw an open invitation (AG-203).
  ["POST DELETE", /^\/vendor\/agestyles\/member-invites\/[a-z0-9_-]+$/i],
];

function reply(response, status, message, headers = {}) {
  response.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...securityHeaders,
    ...headers,
  });
  response.end(JSON.stringify({ message }));
}

createServer({ requestTimeout: 300_000, headersTimeout: 10_000 }, (incoming, outgoing) => {
  if (incoming.url === "/healthz") {
    outgoing.writeHead(200, {
      "content-type": "text/plain",
      "cache-control": "no-store",
      ...securityHeaders,
    });
    return outgoing.end("ok\n");
  }

  if (!incoming.url?.startsWith(`${prefix}/`)) {
    return reply(outgoing, 404, "Route not available in the seller lab");
  }

  const url = new URL(incoming.url, "http://127.0.0.1");
  if (!url.pathname.startsWith(`${prefix}/`)) {
    return reply(outgoing, 404, "Route not available in the seller lab");
  }

  const path = url.pathname.slice(prefix.length);
  const matchingRule = rules.find(([, pattern]) => pattern.test(path));
  if (!matchingRule) return reply(outgoing, 404, "Route not available in the seller lab");

  // Every other body has 30 s to arrive; 10 MB over a Cuban connection need more.
  if (!CATALOG_UPLOAD.test(path)) {
    const deadline = setTimeout(() => incoming.complete || incoming.destroy(), 30_000);
    outgoing.on("close", () => clearTimeout(deadline));
  }

  const origin = incoming.headers.origin;
  if (typeof origin === "string" && !allowedOrigins.has(origin)) {
    return reply(outgoing, 403, "Origin not allowed");
  }

  const corsHeaders =
    typeof origin === "string"
      ? {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": `${matchingRule[0].split(" ").join(", ")}, OPTIONS`,
          "access-control-allow-headers":
            "authorization, content-type, idempotency-key, x-medusa-locale, x-publishable-api-key, x-seller-id",
          "access-control-max-age": "600",
          vary: "Origin",
        }
      : {};

  if (incoming.method === "OPTIONS") {
    const requestedMethod = incoming.headers["access-control-request-method"];
    if (
      typeof requestedMethod !== "string" ||
      !matchingRule[0].split(" ").includes(requestedMethod)
    ) {
      return reply(outgoing, 403, "Method not allowed", corsHeaders);
    }
    outgoing.writeHead(204, { ...securityHeaders, ...corsHeaders });
    return outgoing.end();
  }

  if (!matchingRule[0].split(" ").includes(incoming.method)) {
    return reply(outgoing, 404, "Route not available in the seller lab", corsHeaders);
  }

  const clientIp = incoming.headers["cf-connecting-ip"];
  const client =
    typeof clientIp === "string" && isIP(clientIp)
      ? clientIp
      : (incoming.socket.remoteAddress ?? "unknown");
  if (overLimit(client, incoming.headers.authorization)) {
    return reply(outgoing, 429, "Demasiadas consultas seguidas. Espera un minuto.", {
      ...corsHeaders,
      "retry-after": "60",
    });
  }

  if (
    path === "/auth/member/emailpass" ||
    path === "/auth/customer/emailpass" ||
    /^\/vendor\/agestyles\/my-account\/(password|sessions)$/.test(path)
  ) {
    const attempts = authAttempts.get(client) ?? 0;
    if (attempts >= 8) {
      logFailedLogin(client, path, 429);
      return reply(outgoing, 429, "Too many sign-in attempts. Retry in a minute.", corsHeaders);
    }
    authAttempts.set(client, attempts + 1);
  }
  if (/^\/auth\/(member|customer)\/emailpass\/(reset-password|update|register)$/.test(path)) {
    const resets = resetAttempts.get(client) ?? 0;
    if (resets >= 5)
      return reply(outgoing, 429, "Too many attempts. Retry in a minute.", corsHeaders);
    resetAttempts.set(client, resets + 1);
  }

  if (
    incoming.headers["transfer-encoding"] ||
    Number(incoming.headers["content-length"]) >
      (path === "/vendor/uploads"
        ? 8 * 1024 * 1024
        : CATALOG_UPLOAD.test(path)
          ? 10 * 1024 * 1024
          : 65_536)
  ) {
    return reply(outgoing, 413, "Request body too large", corsHeaders);
  }

  const headers = Object.fromEntries(
    [
      "accept",
      "content-type",
      "content-length",
      "idempotency-key",
      "x-medusa-locale",
      "x-publishable-api-key",
      "authorization",
      "x-seller-id",
      "user-agent",
    ]
      .filter((name) => incoming.headers[name] !== undefined)
      .map((name) => [name, incoming.headers[name]]),
  );

  const backend = request(
    {
      host: "127.0.0.1",
      port: upstreamPort,
      method: incoming.method,
      path: path + url.search,
      headers,
      // The remover may take 120 s. Allow time to store the result, too.
      timeout: path === "/vendor/agestyles/ai-studio/remove-background" ? 135_000 : 30_000,
    },
    (response) => {
      if (
        response.statusCode === 401 &&
        (path === "/auth/member/emailpass" || path === "/auth/customer/emailpass")
      ) {
        logFailedLogin(client, path, response.statusCode);
      }
      outgoing.writeHead(response.statusCode ?? 502, {
        "content-type": response.headers["content-type"] ?? "application/json",
        "cache-control": "no-store",
        // Files of a catalogue request are always downloads (AG-223).
        ...(response.headers["content-disposition"]
          ? { "content-disposition": response.headers["content-disposition"] }
          : {}),
        ...securityHeaders,
        ...corsHeaders,
      });
      response.pipe(outgoing);
    },
  );

  backend.on("timeout", () => backend.destroy(new Error("Mercur timed out")));
  backend.on("error", () => {
    if (outgoing.headersSent) outgoing.destroy();
    else reply(outgoing, 502, "Seller lab backend unavailable", corsHeaders);
  });
  outgoing.on("close", () => backend.destroy());
  incoming.pipe(backend);
}).listen(listenPort, "127.0.0.1", () => {
  console.log(
    `Seller gateway ${prefix || "/"} listening on 127.0.0.1:${listenPort} -> ${upstreamPort}`,
  );
});
