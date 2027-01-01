import { createServer, request } from "node:http";
import { isIP } from "node:net";

// Defaults serve the buyer lab. Production runs the same gateway with
// GATEWAY_PREFIX/GATEWAY_PORT/UPSTREAM_PORT/ALLOWED_ORIGINS set by its compose service.
const prefix = process.env.GATEWAY_PREFIX ?? "/agestyles-lab";
const listenPort = Number(process.env.GATEWAY_PORT ?? 19182);
const upstreamPort = Number(process.env.UPSTREAM_PORT ?? 19081);
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ?? "https://tienda.eav-labs.com")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
);
if (!/^(\/[a-z0-9-]+)?$/.test(prefix) || !listenPort || !upstreamPort) {
  throw new Error("Invalid gateway configuration");
}
// Maintenance flag (AG-44), read on the loopback every 15 s; unknown counts as off.
let maintenanceOn = false;
function pollMaintenance() {
  const check = request(
    {
      host: "127.0.0.1",
      port: upstreamPort,
      path: "/agestyles/maintenance",
      method: "GET",
      timeout: 5000,
    },
    (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => {
        try {
          maintenanceOn = response.statusCode === 200 && JSON.parse(body).enabled === true;
        } catch {
          maintenanceOn = false;
        }
      });
    },
  );
  check.on("error", () => undefined);
  check.on("timeout", () => check.destroy());
  check.end();
}
pollMaintenance();
setInterval(pollMaintenance, 15_000).unref();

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
const receiptAttempts = new Map();
const chatAttempts = new Map();
const locationAttempts = new Map();
const buyerChatPath = "/store/agestyles/buyer-chat";
// Password-reset requests (AG-19): a tighter per-IP bucket than sign-in, so the emailed
// link cannot be used to spam an inbox or to guess reset tokens.
const resetAttempts = new Map();
const reset = setInterval(() => {
  clientRequests.clear();
  authAttempts.clear();
  resetAttempts.clear();
  receiptAttempts.clear();
  chatAttempts.clear();
  locationAttempts.clear();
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

const deliveryLocationPath = "/store/agestyles/delivery-location";
const rules = [
  ["POST", /^\/store\/agestyles\/delivery-location$/],
  ["GET", /^\/store\/(regions|offers|shipping-options|payment-providers)$/],
  ["GET", /^\/store\/(product-categories|sellers)$/],
  ["GET", /^\/store\/sellers\/sel_[a-z0-9]+$/i],
  ["GET", /^\/store\/catalog-comparison$/],
  ["GET", /^\/store\/agestyles\/mobile-config$/],
  ["GET", /^\/store\/agestyles\/exchange-rate$/],
  ["GET", /^\/store\/agestyles\/currency-rates$/],
  [
    "GET",
    /^\/store\/agestyles\/(catalog|home|maintenance|shipping-options|store-info|store-directory|store-address|plans)$/,
  ],
  // Sales running now and quantity prices (AG-225): public, like the prices themselves.
  ["GET", /^\/store\/agestyles\/offer-discounts$/],
  // Anonymous product/store events (AG-59/AG-60): public by design, validated twice in the API.
  ["POST", /^\/store\/agestyles\/events$/],
  ["POST", /^\/store\/agestyles\/buyer-chat$/],
  // Coupon code typed in the cart (AG-80); the API finds the store and checks the rules.
  ["POST DELETE", /^\/store\/agestyles\/cart-coupon$/],
  ["GET", /^\/store\/agestyles\/sales-agents\/[a-z0-9]{4,12}$/i],
  ["GET", /^\/store\/products(?:\/prod_[a-z0-9]+)?$/i],
  ["POST", /^\/store\/carts$/],
  ["GET POST", /^\/store\/carts\/cart_[a-z0-9]+$/i],
  ["POST", /^\/store\/carts\/cart_[a-z0-9]+\/(line-items|shipping-methods|complete)$/i],
  ["POST", /^\/store\/carts\/cart_[a-z0-9]+\/customer$/i],
  ["POST DELETE", /^\/store\/carts\/cart_[a-z0-9]+\/line-items\/cali_[a-z0-9]+$/i],
  ["POST", /^\/store\/payment-collections(?:\/pay_col_[a-z0-9]+\/payment-sessions)?$/i],
  ["POST", /^\/auth\/customer\/emailpass(?:\/register)?$/],
  // First sign-in of an account from the old catalog (AG-32 phase C); counted as a sign-in.
  ["POST", /^\/store\/agestyles\/legacy-login$/],
  // Choose a new password from the emailed link (AG-19); the token travels as a bearer.
  ["POST", /^\/auth\/customer\/emailpass\/(reset-password|update)$/],
  // Create the customer profile right after registering (the registration token travels as a bearer).
  ["POST", /^\/store\/customers$/],
  ["GET POST", /^\/store\/customers\/me$/],
  // Delete the account or change its password, with the current one (AG-215, AG-304); counted as
  // sign-in attempts.
  ["POST", /^\/store\/agestyles\/account\/(delete|password)$/],
  // Saved delivery addresses of the signed-in customer (Mi cuenta and checkout).
  ["GET POST", /^\/store\/customers\/me\/addresses$/],
  ["POST DELETE", /^\/store\/customers\/me\/addresses\/cu?addr_[a-z0-9]+$/i],
  ["GET", /^\/store\/order-groups(?:\/og_[a-z0-9]+)?$/i],
  ["GET", /^\/store\/orders\/order_[a-z0-9]+\/tracking$/i],
  // How far each order of the purchase history is (AG-200).
  ["GET", /^\/store\/agestyles\/order-status$/],
  // Payment proofs for one of the customer's own orders (P1 fix): the server forces a
  // customer actor (AUTHENTICATE) and only returns proofs of orders that belong to them.
  ["GET POST", /^\/store\/orders\/order_[a-z0-9]+\/manual-payments$/i],
  // AG-78: pay an order in USD or CUP (the CUP amount is frozen in the order).
  ["GET POST", /^\/store\/orders\/order_[a-z0-9]+\/settlement$/i],
  // What the buyer can do with an own order, and cancelling it (AG-255).
  ["GET", /^\/store\/agestyles\/orders\/order_[a-z0-9]+$/i],
  ["POST", /^\/store\/agestyles\/orders\/order_[a-z0-9]+\/cancel$/i],
  // Orders bought without account: the link by email and its use, with the account's session.
  ["POST", /^\/store\/agestyles\/guest-orders\/(link|claim)$/],
  // How to pay (AG-257): one of the customer's own orders, or the purchase just made by its cart.
  ["GET", /^\/store\/orders\/order_[a-z0-9]+\/payment-details$/i],
  ["POST", /^\/store\/agestyles\/payment-details$/],
  // Notifications (AG-19): inbox, push devices and channel preferences of the signed-in customer.
  ["GET", /^\/store\/agestyles\/notifications$/],
  ["POST", /^\/store\/agestyles\/notifications\/read$/],
  ["POST", /^\/store\/agestyles\/devices$/],
  ["DELETE", /^\/store\/agestyles\/devices\/adevice_[a-z0-9]+$/i],
  ["GET POST", /^\/store\/agestyles\/notification-preferences$/],
  // Reviews of delivered orders (AG-224). Mercur's own /store/reviews stays closed: it does not
  // check the delivery.
  ["GET POST", /^\/store\/agestyles\/reviews$/],
  ["GET", /^\/store\/agestyles\/reviews\/orders\/order_[a-z0-9]+$/i],
  // Followed stores (AG-70): list, follow, unfollow and the new-product alert of the signed-in customer.
  ["GET POST", /^\/store\/agestyles\/store-follows$/],
  // «Avísame cuando vuelva» (AG-164): the public status and the signed-in customer's requests.
  // What a product's page says of its colours, measures and stores (AG-256).
  ["GET", /^\/store\/agestyles\/product-page\/prod_[a-z0-9]+$/i],
  ["GET", /^\/store\/agestyles\/restock-status\/prod_[a-z0-9]+$/i],
  ["GET POST", /^\/store\/agestyles\/restock-alerts$/],
  ["DELETE", /^\/store\/agestyles\/restock-alerts\/variant_[a-z0-9]+$/i],
  ["GET POST", /^\/store\/agestyles\/store-application$/],
  ["POST", /^\/store\/agestyles\/store-application\/submit$/],
  ["POST DELETE", /^\/store\/agestyles\/store-follows\/sel_[a-z0-9]+$/i],
  ["POST", /^\/store\/order-quotes$/],
  ["POST", /^\/store\/order-quotes\/[a-z0-9_-]+\/accept$/i],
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

async function deliveryLocation(incoming, outgoing, corsHeaders) {
  let body;
  try {
    if (!String(incoming.headers["content-type"] ?? "").startsWith("application/json")) {
      return reply(outgoing, 415, "Se esperaba JSON.", corsHeaders);
    }
    let bytes = 0;
    const chunks = [];
    for await (const part of incoming) {
      bytes += part.length;
      if (bytes > 2048) return reply(outgoing, 413, "Consulta demasiado larga.", corsHeaders);
      chunks.push(part);
    }
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch {
    return reply(outgoing, 400, "Consulta de ubicación no válida.", corsHeaders);
  }
  const inBounds = (lat, lon) =>
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 22.9 &&
    lat <= 23.25 &&
    lon >= -82.65 &&
    lon <= -82.0;
  const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const url = new URL("http://127.0.0.1:3108/api/v1/search/");
  let point;
  if (typeof body.query === "string" && !body.point) {
    const query = body.query.trim();
    // Contact info, links and delivery notes are not part of a street search.
    if (query.length < 3 || query.length > 120 || /@|https?:|\d{7}|[\r\n]/i.test(query)) {
      return reply(outgoing, 400, "Escribe solo la dirección que quieres buscar.", corsHeaders);
    }
    url.pathname += "suggest";
    url.searchParams.set("q", query);
    if (body.area !== undefined) {
      const area = text(body.area, 80);
      if (!/^[\p{L}0-9 ]+$/u.test(area))
        return reply(outgoing, 400, "Municipio no válido.", corsHeaders);
      url.searchParams.set("area", area);
    }
  } else if (!("query" in body) && inBounds(body.point?.lat, body.point?.lng)) {
    point = body.point;
    url.pathname += "reverse";
    url.searchParams.set("lat", String(point.lat));
    url.searchParams.set("lon", String(point.lng));
  } else {
    return reply(outgoing, 400, "Elige una ubicación de La Habana.", corsHeaders);
  }

  try {
    // Fixed local URL, no forwarded cookies, headers, tokens, or user identifiers.
    const response = await fetch(url, { signal: AbortSignal.timeout(3500), redirect: "error" });
    if (!response.ok) {
      return reply(
        outgoing,
        response.status === 429 ? 429 : 502,
        "Ruta Habana no está disponible ahora.",
        corsHeaders,
      );
    }
    const result = await response.json();
    const rows = point ? (result.place ? [result.place] : []) : result.places;
    if (!Array.isArray(rows)) throw new Error();
    const zonesOnly = !point && body.zonesOnly === true;
    const seenZones = new Set();
    const places = rows
      .slice(0, zonesOnly ? 40 : 8)
      .flatMap((row) => {
        const lat = point?.lat ?? row?.lat;
        const lng = point?.lng ?? row?.lon;
        const label = text(row?.label ?? row?.name, 220);
        const area = text(row?.area, 80);
        const street = text(row?.street, 180);
        if (!label || !area || !inBounds(lat, lng)) return [];
        if (zonesOnly) {
          if (!["barrio", "localidad", "municipio"].includes(row.kind) || row.precision !== "zona")
            return [];
          const name = text(row.name, 80);
          const zone = name === area ? area : name + " · " + area;
          if (!name || zone.length > 80 || seenZones.has(zone)) return [];
          seenZones.add(zone);
          return [{ lat, lng, area, label: zone, zone: true }];
        }
        return [{ lat, lng, label, area, ...(street ? { street } : {}) }];
      })
      .slice(0, 5);
    outgoing.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...securityHeaders,
      ...corsHeaders,
    });
    outgoing.end(JSON.stringify({ places }));
  } catch {
    if (!outgoing.destroyed)
      reply(outgoing, 502, "Ruta Habana no está disponible ahora.", corsHeaders);
  }
}

createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (incoming, outgoing) => {
  if (!incoming.url?.startsWith(prefix + "/")) {
    return reply(outgoing, 404, "Route not available in the buyer lab");
  }
  const url = new URL(incoming.url, "http://127.0.0.1");
  if (!url.pathname.startsWith(prefix + "/")) {
    return reply(outgoing, 404, "Route not available in the buyer lab");
  }
  const path = url.pathname.slice(prefix.length);
  const matchingRule = rules.find(([, pattern]) => pattern.test(path));
  if (!matchingRule) return reply(outgoing, 404, "Route not available in the buyer lab");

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
            "authorization, content-type, idempotency-key, if-none-match, x-medusa-locale, x-publishable-api-key",
          "access-control-expose-headers": "etag",
          "access-control-max-age": "600",
          vary: "Origin",
        }
      : {};

  if (incoming.method === "OPTIONS") {
    const requestedMethod = incoming.headers["access-control-request-method"];
    const methods = matchingRule[0].split(" ");
    if (typeof requestedMethod !== "string" || !methods.includes(requestedMethod)) {
      return reply(outgoing, 403, "Method not allowed", corsHeaders);
    }
    outgoing.writeHead(204, { ...securityHeaders, ...corsHeaders });
    return outgoing.end();
  }

  const allowed = matchingRule[0].split(" ").includes(incoming.method);
  if (!allowed) return reply(outgoing, 404, "Route not available in the buyer lab", corsHeaders);

  const clientIp = incoming.headers["cf-connecting-ip"];
  const client =
    typeof clientIp === "string" && isIP(clientIp) ? clientIp : incoming.socket.remoteAddress;
  if (overLimit(client, incoming.headers.authorization)) {
    return reply(outgoing, 429, "Demasiadas consultas seguidas. Espera un minuto.", {
      ...corsHeaders,
      "retry-after": "60",
    });
  }
  if (
    path.startsWith("/auth/customer/emailpass") ||
    path === "/store/agestyles/legacy-login" ||
    path.startsWith("/store/agestyles/account/")
  ) {
    const attempts = authAttempts.get(client) ?? 0;
    if (attempts >= 10) {
      logFailedLogin(client, path, 429);
      return reply(outgoing, 429, "Too many sign-in attempts. Retry in a minute.", corsHeaders);
    }
    authAttempts.set(client, attempts + 1);
  }
  if (
    path === "/auth/customer/emailpass/reset-password" ||
    path === "/auth/customer/emailpass/update"
  ) {
    const resets = resetAttempts.get(client) ?? 0;
    if (resets >= 5)
      return reply(
        outgoing,
        429,
        "Too many password-reset attempts. Retry in a minute.",
        corsHeaders,
      );
    resetAttempts.set(client, resets + 1);
  }

  // Maintenance (AG-44): no carts or checkout while the administration has it on.
  if (
    maintenanceOn &&
    incoming.method !== "GET" &&
    /^\/store\/(carts|payment-collections|order-quotes)/.test(path)
  ) {
    return reply(
      outgoing,
      503,
      "AgeStyles está en mantenimiento. Vuelve a intentarlo en un rato.",
      corsHeaders,
    );
  }

  const receiptUpload =
    incoming.method === "POST" && /^\/store\/orders\/order_[a-z0-9]+\/manual-payments$/i.test(path);
  if (receiptUpload) {
    const attempts = receiptAttempts.get(client) ?? 0;
    if (attempts >= 10) return reply(outgoing, 429, "Retry in a minute", corsHeaders);
    receiptAttempts.set(client, attempts + 1);
  }
  const isBuyerChat = path === buyerChatPath;
  const isDeliveryLocation = path === deliveryLocationPath;
  const maxBodyBytes = isDeliveryLocation
    ? 2048
    : isBuyerChat
      ? 4096
      : receiptUpload
        ? 6 * 1024 * 1024
        : 65_536;
  if (
    incoming.headers["transfer-encoding"] ||
    Number(incoming.headers["content-length"]) > maxBodyBytes
  ) {
    return reply(outgoing, 413, "Request body too large", corsHeaders);
  }

  if (isDeliveryLocation) {
    const attempts = locationAttempts.get(client) ?? 0;
    if (attempts >= 60 || (!locationAttempts.has(client) && locationAttempts.size >= 8192)) {
      return reply(outgoing, 429, "Demasiadas consultas de ubicación. Inténtalo en un minuto.", {
        ...corsHeaders,
        "retry-after": "60",
      });
    }
    locationAttempts.set(client, attempts + 1);
    void deliveryLocation(incoming, outgoing, corsHeaders);
    return;
  }
  if (isBuyerChat) {
    const attempts = chatAttempts.get(client) ?? 0;
    if (attempts >= 30 || (!chatAttempts.has(client) && chatAttempts.size >= 8192)) {
      return reply(outgoing, 429, "Demasiadas consultas. Inténtalo en un minuto.", {
        ...corsHeaders,
        "retry-after": "60",
      });
    }
    chatAttempts.set(client, attempts + 1);
  }

  const headers = Object.fromEntries(
    [
      "accept",
      "content-type",
      "content-length",
      ...(path === "/store/agestyles/mobile-config" ? ["if-none-match"] : []),
      "idempotency-key",
      "x-medusa-locale",
      "x-publishable-api-key",
      "authorization",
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
      timeout: 30_000,
    },
    (response) => {
      if (
        response.statusCode === 401 &&
        (path.startsWith("/auth/customer/emailpass") || path === "/store/agestyles/legacy-login")
      ) {
        logFailedLogin(client, path, response.statusCode);
      }
      outgoing.writeHead(response.statusCode, {
        ...(path === "/store/agestyles/mobile-config" && response.headers.etag
          ? { etag: response.headers.etag }
          : {}),
        "content-type": response.headers["content-type"] ?? "application/json",
        "cache-control": "no-store",
        ...securityHeaders,
        ...corsHeaders,
      });
      response.pipe(outgoing);
    },
  );
  backend.on("timeout", () => backend.destroy(new Error("Mercur timed out")));
  backend.on("error", () => {
    if (outgoing.headersSent) outgoing.destroy();
    else reply(outgoing, 502, "Buyer lab backend unavailable", corsHeaders);
  });
  outgoing.on("close", () => backend.destroy());
  incoming.pipe(backend);
}).listen(listenPort, "127.0.0.1", () => {
  console.log(
    `Buyer gateway ${prefix || "/"} listening on 127.0.0.1:${listenPort} -> ${upstreamPort}`,
  );
});
