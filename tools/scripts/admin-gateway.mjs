import { createServer, request } from "node:http";
import { isIP } from "node:net";

// Marketplace administration for Negocio (AG-32). Only the admin routes its screens use are
// forwarded; the rest of the Admin API stays closed. Production sets GATEWAY_PREFIX,
// GATEWAY_PORT, UPSTREAM_PORT and ALLOWED_ORIGINS in its compose service.
const prefix = process.env.GATEWAY_PREFIX ?? "/admin-app";
const listenPort = Number(process.env.GATEWAY_PORT ?? 19188);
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

/** A price list (PDF or photo) of a store's request, read into rows by AI (AG-228). */
const CATALOG_READER =
  /^\/admin\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+\/files\/ctfile_[a-z0-9]+\/read$/i;

const reset = setInterval(() => {
  clientRequests.clear();
  authAttempts.clear();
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

const ID = "[a-z0-9_]+";
const rules = [
  // Sign-in of the `user` actor and who is signed in.
  ["POST", /^\/business-session\/user\/(start|renew|end)$/],
  ["POST", /^\/auth\/user\/emailpass$/],
  // Accepting an administrator invitation: create the identity, then accept with the token.
  ["POST", /^\/auth\/user\/emailpass\/register$/],
  ["POST", /^\/admin\/invites\/accept$/],
  ["GET", /^\/admin\/users\/me$/],
  ["GET", /^\/admin\/agestyles\/publisher\/access$/],
  ["GET POST", /^\/admin\/agestyles\/publisher$/],
  // Users: administrators, invitations, customers and store members.
  ["GET", /^\/admin\/users$/],
  ["GET POST", /^\/admin\/invites$/],
  ["DELETE", new RegExp(`^/admin/invites/${ID}$`, "i")],
  ["POST", new RegExp(`^/admin/invites/${ID}/resend$`, "i")],
  ["GET", /^\/admin\/customers$/],
  ["GET", /^\/admin\/members$/],
  // Everyone as one list of people, and the superadmin's actions on them (AG-45).
  ["GET POST", /^\/admin\/agestyles\/people$/],
  // Stores.
  ["GET", /^\/admin\/sellers$/],
  ["GET", new RegExp(`^/admin/sellers/${ID}$`, "i")],
  [
    "POST",
    new RegExp(`^/admin/sellers/${ID}/(approve|suspend|unsuspend|terminate|unterminate)$`, "i"),
  ],
  ["GET", new RegExp(`^/admin/sellers/${ID}/members$`, "i")],
  ["GET", new RegExp(`^/admin/sellers/${ID}/members/invites$`, "i")],
  ["POST", new RegExp(`^/admin/sellers/${ID}/members/invite$`, "i")],
  // Orders and manual payments.
  ["GET", /^\/admin\/orders$/],
  ["GET", new RegExp(`^/admin/orders/${ID}$`, "i")],
  ["GET", /^\/admin\/manual-payments$/],
  ["GET", new RegExp(`^/admin/manual-payments/${ID}/receipt$`, "i")],
  ["POST", new RegExp(`^/admin/manual-payments/${ID}/(verify|reject)$`, "i")],
  // Tienda's home: banners and featured products, and the banner images.
  ["GET POST", /^\/admin\/agestyles\/home$/],
  // A store's public information, editable by the administration (AG-55).
  ["GET POST", new RegExp(`^/admin/agestyles/stores/sel_[A-Za-z0-9]+/info$`)],
  // One store: its figures, its profile, managing it, its application and its owner (AG-253).
  ["GET POST", /^\/admin\/agestyles\/stores$/],
  ["POST", /^\/admin\/agestyles\/announcements$/],
  ["GET", /^\/admin\/agestyles\/stores\/sel_[A-Za-z0-9]+$/],
  ["GET POST", /^\/admin\/agestyles\/stores\/sel_[A-Za-z0-9]+\/profile$/],
  ["POST DELETE", /^\/admin\/agestyles\/stores\/sel_[A-Za-z0-9]+\/manage$/],
  ["POST", /^\/admin\/agestyles\/stores\/sel_[A-Za-z0-9]+\/(reject|owner-invite)$/],
  // How a store gets paid (AG-257); its owner is told of every change.
  ["GET POST", new RegExp(`^/admin/agestyles/stores/sel_[A-Za-z0-9]+/payment-details$`)],
  // Deleting a store without orders (the API refuses otherwise and asks to close it for good).
  ["GET POST", new RegExp(`^/admin/agestyles/stores/sel_[A-Za-z0-9]+/delete$`)],
  ["GET", /^\/admin\/agestyles\/overview$/],
  // What waits for a decision, and who changed what (AG-254).
  ["GET", /^\/admin\/agestyles\/(pending|activity)$/],
  // Orders of every store and what the administration does with one (AG-254).
  ["GET", /^\/admin\/agestyles\/orders(\/export)?$/],
  [
    "POST",
    /^\/admin\/agestyles\/orders\/order_[A-Za-z0-9_-]+\/(cancel|void-payment|collect|back)$/,
  ],
  ["GET POST", /^\/admin\/agestyles\/orders\/order_[A-Za-z0-9_-]+\/note$/],
  // Products of every store: see, edit, take off sale and put back (AG-254).
  ["GET", /^\/admin\/agestyles\/products$/],
  ["GET POST", /^\/admin\/agestyles\/products\/prod_[A-Za-z0-9_-]+$/],
  ["POST", /^\/admin\/agestyles\/products\/prod_[A-Za-z0-9_-]+\/(withdraw|publish)$/],
  // Tarifas de entrega a domicilio (AG-77): ajustes y aplicación a las tiendas.
  ["GET POST", /^\/admin\/agestyles\/delivery$/],
  ["GET POST", /^\/admin\/agestyles\/currency$/],
  // Stores' own web address: requests to review (AG-80).
  ["GET POST", /^\/admin\/agestyles\/subdomains$/],
  // Plans and each store's plan (AG-82).
  ["GET POST", /^\/admin\/agestyles\/plans$/],
  ["POST", /^\/admin\/agestyles\/delivery\/options$/],
  // Llevar un pedido a su siguiente etapa de entrega en nombre de la tienda (pruebas o correcciones).
  ["POST", /^\/admin\/agestyles\/orders\/order_[A-Za-z0-9_-]+\/advance$/],
  // One rule per path: the first match decides, so a second one for POST would never apply.
  ["GET POST", /^\/admin\/agestyles\/orders\/order_[A-Za-z0-9_-]+\/returns$/],
  // Reviews (AG-224): the reported ones first; hide or show with a reason.
  ["GET", /^\/admin\/agestyles\/reviews$/],
  ["POST", /^\/admin\/agestyles\/reviews\/rev_[A-Za-z0-9]+$/],
  ["GET", /^\/admin\/agestyles\/category-requests$/],
  // Catalogues the stores send to be prepared (AG-223).
  ["GET", /^\/admin\/agestyles\/catalog-requests$/],
  ["GET POST", /^\/admin\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+$/i],
  ["GET", /^\/admin\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+\/files\/ctfile_[a-z0-9]+$/i],
  ["POST", CATALOG_READER],
  ["POST", /^\/admin\/agestyles\/catalog-requests\/ctreq_[a-z0-9]+\/products$/i],
  ["GET", /^\/admin\/agestyles\/notifications$/],
  ["GET POST", /^\/admin\/agestyles\/maintenance$/],
  // Codificadores (AG-42): categories through Medusa, sizes and brands as Mercur global
  // attributes. Deleting only through the guarded AgeStyles routes, which refuse what a product
  // uses (AG-243): Mercur's own DELETE of a value does not check it and stays closed.
  ["GET", /^\/admin\/agestyles\/codifiers\/categories$/],
  ["DELETE", /^\/admin\/agestyles\/codifiers\/categories\/pcat_[A-Za-z0-9]+$/],
  // Its products to another category, the order of a list and the shared colours (AG-254).
  ["POST", /^\/admin\/agestyles\/codifiers\/categories\/pcat_[A-Za-z0-9]+\/move$/],
  ["POST", /^\/admin\/agestyles\/codifiers\/(order|colors)$/],
  ["GET POST DELETE", /^\/admin\/agestyles\/codifiers\/attributes\/pattr_[A-Za-z0-9]+$/],
  [
    "POST DELETE",
    /^\/admin\/agestyles\/codifiers\/attributes\/pattr_[A-Za-z0-9]+\/values\/pattrval_[A-Za-z0-9]+$/,
  ],
  // Familias de características (AG-42): la administración las define por categoría y publica
  // versiones; la asignación a un producto valida los valores contra la versión publicada.
  ["GET POST", /^\/admin\/catalog-families$/],
  ["GET POST DELETE", /^\/admin\/catalog-families\/[A-Za-z0-9_]+$/],
  ["POST", /^\/admin\/catalog-families\/[A-Za-z0-9_]+\/versions$/],
  ["POST", /^\/admin\/catalog-families\/[A-Za-z0-9_]+\/versions\/[A-Za-z0-9_]+\/publish$/],
  ["POST DELETE", /^\/admin\/products\/prod_[A-Za-z0-9]+\/catalog-family$/],
  ["GET POST", /^\/admin\/product-categories$/],
  ["GET POST", /^\/admin\/product-categories\/pcat_[A-Za-z0-9]+$/],
  ["GET POST", /^\/admin\/product-attributes$/],
  ["GET POST", /^\/admin\/product-attributes\/pattr_[A-Za-z0-9]+$/],
  ["POST", /^\/admin\/product-attributes\/pattr_[A-Za-z0-9]+\/values$/],
  ["POST", /^\/admin\/product-attributes\/pattr_[A-Za-z0-9]+\/values\/pattrval_[A-Za-z0-9]+$/],
  ["POST", /^\/admin\/agestyles\/notifications\/read$/],
  ["POST", /^\/admin\/agestyles\/category-requests\/catreq_[A-Za-z0-9]+$/],
  ["POST", /^\/admin\/uploads$/],
  // Product publication review: what a request changes, and the decision with its reason (AG-201).
  ["GET POST", /^\/admin\/agestyles\/product-changes\/prodch_[A-Za-z0-9]+$/],
  ["GET", /^\/admin\/agestyles\/order-payments$/],
  // Deciding only through our route: Mercur's confirm does not record the units that go (AG-249).
  ["GET", /^\/admin\/product-changes$/],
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

// The app never receives a Publicador credential. Resolve the Medusa user from the
// existing administrator session; never take an account id or a target URL from the request.
const publisherKeys = new Map();
for (const entry of (process.env.PUBLISHER_GRANTS ?? "").split(",").filter(Boolean)) {
  const [user, key] = entry.split(":");
  if (!/^user_[a-z0-9]+$/i.test(user) || !/^[a-f0-9]{64}$/.test(key) || publisherKeys.has(user))
    throw Error("Invalid publisher grant");
  publisherKeys.set(user, key);
}
const publisherPort = Number(process.env.PUBLISHER_PORT || 3086);
async function publisher(incoming, outgoing, corsHeaders, access) {
  const send = (status, data) => {
    outgoing.writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...securityHeaders,
      ...corsHeaders,
    });
    outgoing.end(JSON.stringify(data));
  };
  const authorization = incoming.headers.authorization;
  if (!/^Bearer [^ ]+$/i.test(authorization ?? ""))
    return reply(outgoing, 401, "Inicia sesión como administrador.", corsHeaders);
  try {
    const identity = await fetch(`http://127.0.0.1:${upstreamPort}/admin/users/me`, {
      headers: { authorization },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!identity.ok)
      return reply(
        outgoing,
        identity.status === 401 ? 401 : 403,
        "Acceso restringido.",
        corsHeaders,
      );
    const key = publisherKeys.get((await identity.json()).user?.id);
    if (access) return send(200, { enabled: !!key });
    if (!key) return reply(outgoing, 403, "No tienes acceso al Publicador.", corsHeaders);
    let body;
    if (incoming.method === "POST") {
      if (!/^application\/json(?:;|$)/i.test(incoming.headers["content-type"] ?? ""))
        return reply(outgoing, 415, "Se requiere JSON.", corsHeaders);
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      body = Buffer.concat(chunks);
    }
    const result = await fetch(`http://127.0.0.1:${publisherPort}/api/v1/agestyles/schedule`, {
      method: incoming.method,
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (result.status === 401 || result.status >= 500) throw Error();
    return send(result.status, await result.json());
  } catch {
    return reply(outgoing, 502, "No se pudo consultar el Publicador.", corsHeaders);
  }
}

createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (incoming, outgoing) => {
  if (incoming.url === "/healthz") {
    outgoing.writeHead(200, {
      "content-type": "text/plain",
      "cache-control": "no-store",
      ...securityHeaders,
    });
    return outgoing.end("ok\n");
  }

  if (!incoming.url?.startsWith(`${prefix}/`)) {
    return reply(outgoing, 404, "Route not available");
  }

  const url = new URL(incoming.url, "http://127.0.0.1");
  if (!url.pathname.startsWith(`${prefix}/`)) {
    return reply(outgoing, 404, "Route not available");
  }

  const path = url.pathname.slice(prefix.length);
  const matchingRule = rules.find(([, pattern]) => pattern.test(path));
  if (!matchingRule) return reply(outgoing, 404, "Route not available");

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
            "authorization, content-type, idempotency-key, x-medusa-locale",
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
    return reply(outgoing, 404, "Route not available", corsHeaders);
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

  if (path === "/auth/user/emailpass" || path === "/auth/user/emailpass/register") {
    const attempts = authAttempts.get(client) ?? 0;
    if (attempts >= 5) {
      logFailedLogin(client, path, 429);
      return reply(outgoing, 429, "Too many sign-in attempts. Retry in a minute.", corsHeaders);
    }
    authAttempts.set(client, attempts + 1);
  }

  if (
    incoming.headers["transfer-encoding"] ||
    Number(incoming.headers["content-length"]) >
      (path === "/admin/agestyles/publisher"
        ? 12 * 1024 * 1024
        : path === "/admin/uploads"
          ? 8 * 1024 * 1024
          : 65_536)
  ) {
    return reply(outgoing, 413, "Request body too large", corsHeaders);
  }

  if (path === "/admin/agestyles/publisher" || path === "/admin/agestyles/publisher/access") {
    return void publisher(incoming, outgoing, corsHeaders, path.endsWith("/access"));
  }
  const headers = Object.fromEntries(
    [
      "accept",
      "content-type",
      "content-length",
      "idempotency-key",
      "x-medusa-locale",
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
      // The AI takes longer to read a whole document than any other route to answer.
      timeout: CATALOG_READER.test(path) ? 95_000 : 30_000,
    },
    (response) => {
      if (
        response.statusCode === 401 &&
        (path === "/auth/user/emailpass" || path === "/auth/user/emailpass/register")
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
