// AG-82: plans and modules against a running Commerce API (never production). Creates a new
// store with a new member, a plan «Prueba AG82», and checks the 403s, limits and going back to
// «Completo». Use a throwaway copy of the lab database: it writes a store, products and a plan.
// Run: BASE=http://127.0.0.1:<port> ADMIN_EMAIL=... ADMIN_PASSWORD=... node apps/commerce-api/scripts/verify-plans.mjs
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const base = process.env.BASE;
// It writes data: only a local API, never the lab one behind the public beta (19081) or production.
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base ?? "") || base.endsWith(":19081")) {
  console.error(
    "BASE debe ser una API local de prueba (http://127.0.0.1:<puerto>), no la del laboratorio.",
  );
  process.exit(2);
}
let failures = 0;
const results = [];

async function call(path, { method = "GET", token, seller, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(seller ? { "x-seller-id": seller } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json };
}

async function check(label, promise, expected, extra) {
  const result = await promise;
  const ok = result.status === expected && (!extra || extra(result.json));
  results.push(
    `${ok ? "PASS" : "FAIL"} ${label} → ${result.status}${ok ? "" : ` ${JSON.stringify(result.json).slice(0, 300)}`}`,
  );
  if (!ok) failures++;
  return result;
}

// Administration.
const admin = await call("/auth/user/emailpass", {
  method: "POST",
  body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
});
assert.equal(admin.status, 200, JSON.stringify(admin.json));
const adminToken = admin.json.token;

// A brand-new store owned by a brand-new member.
const email = `ag82-${randomBytes(4).toString("hex")}@example.com`;
const password = randomBytes(12).toString("hex");
const registered = await call("/auth/member/emailpass/register", {
  method: "POST",
  body: { email, password },
});
assert.equal(registered.status, 200, JSON.stringify(registered.json));
const created = await call("/vendor/sellers", {
  method: "POST",
  token: registered.json.token,
  body: {
    name: `Prueba AG82 ${email.slice(5, 13)}`,
    email,
    member_email: email,
    currency_code: "usd",
  },
});
assert.ok([200, 201].includes(created.status), JSON.stringify(created.json));
const sellerId = created.json.seller?.id;
assert.ok(sellerId, JSON.stringify(created.json));
const login = await call("/auth/member/emailpass", { method: "POST", body: { email, password } });
assert.equal(login.status, 200, JSON.stringify(login.json));
const token = login.json.token;
const as = (path, options = {}) => call(path, { token, seller: sellerId, ...options });

// 1. Without a plan, everything.
await check(
  "sin plan: GET /vendor/agestyles/plan es «Completo»",
  as("/vendor/agestyles/plan"),
  200,
  (j) => j.access?.unrestricted === true && j.access.plan.name === "Completo",
);
await check("sin plan: dirección web abierta", as("/vendor/agestyles/subdomain"), 200);

// 2. A reduced plan, assigned by the administration.
const plan = {
  name: "Prueba AG82",
  price_usd: 3,
  modules: ["coupons"],
  limits: { products: 1, images_per_product: 1, members: 1 },
};
await check(
  "admin crea el plan",
  call("/admin/agestyles/plans", {
    method: "POST",
    token: adminToken,
    body: { action: "save_plan", plan },
  }),
  200,
  (j) => j.plans?.some((p) => p.id === "prueba-ag82"),
);
await check(
  "admin asigna el plan a la tienda",
  call("/admin/agestyles/plans", {
    method: "POST",
    token: adminToken,
    body: {
      action: "assign",
      seller_id: sellerId,
      plan_id: "prueba-ag82",
      add: ["analytics"],
      remove: [],
    },
  }),
  200,
  (j) => j.stores?.find((s) => s.seller_id === sellerId)?.access.plan.id === "prueba-ag82",
);
await check(
  "con plan: la tienda ve su plan (cupones + análisis)",
  as("/vendor/agestyles/plan"),
  200,
  (j) => JSON.stringify(j.access.modules) === JSON.stringify(["coupons", "analytics"]),
);
await check("con plan: punto de venta → 403 en español", as("/vendor/agestyles/pos"), 403, (j) =>
  /Punto de venta.*no está incluido/.test(j.message),
);
await check("con plan: comisiones → 403", as("/vendor/agestyles/sales-agents"), 403);
await check("con plan: dirección web → 403", as("/vendor/agestyles/subdomain"), 403);
await check("con plan: cupones (incluido) → 200", as("/vendor/agestyles/coupons"), 200);
await check(
  "con plan: análisis (añadido a la tienda) → 200",
  as("/vendor/agestyles/analytics"),
  200,
);
await check("con plan: leer modo de venta (libre) → 200", as("/vendor/agestyles/sales-mode"), 200);
await check(
  "con plan: cambiar modo de venta → 403",
  as("/vendor/agestyles/sales-mode", { method: "POST", body: { mode: "marketplace" } }),
  403,
);
await check(
  "con plan: información de la tienda (base) → 200",
  as("/vendor/agestyles/store-info"),
  200,
);

// 3. Limits.
await check(
  "límite de fotos: 2 fotos con límite 1 → 403",
  as("/vendor/products", {
    method: "POST",
    body: {
      title: `Producto AG82 A ${email.slice(5, 13)}`,
      images: [{ url: "https://example.com/a.jpg" }, { url: "https://example.com/b.jpg" }],
    },
  }),
  403,
  (j) => /1 fotos por producto/.test(j.message),
);
const first = await check(
  "primer producto (cabe) → 201",
  as("/vendor/products", {
    method: "POST",
    body: { title: `Producto AG82 A ${email.slice(5, 13)}`, status: "draft" },
  }),
  201,
);
if (first.status !== 201)
  results.push(`  (detalle alta: ${JSON.stringify(first.json).slice(0, 300)})`);
await check(
  "segundo producto con límite 1 → 403",
  as("/vendor/products", {
    method: "POST",
    body: { title: `Producto AG82 B ${email.slice(5, 13)}`, status: "draft" },
  }),
  403,
  (j) => /hasta 1 productos/.test(j.message),
);
await check(
  "invitar miembro con límite 1 → 403",
  as(`/vendor/sellers/${sellerId}/members`, {
    method: "POST",
    body: { email: `x-${email}`, role_id: "role_seller_support" },
  }),
  403,
  (j) => /usuarios en el equipo/.test(j.message),
);

// 4. Security: no session, and someone else's store.
await check(
  "sin sesión: punto de venta → 401",
  call("/vendor/agestyles/pos", { seller: sellerId }),
  401,
);
const other = (await call("/admin/agestyles/plans", { token: adminToken })).json.stores.find(
  (s) => s.seller_id !== sellerId,
);
await check(
  "tienda ajena en la cabecera → 403 (Mercur)",
  as("/vendor/agestyles/coupons", { seller: other.seller_id }),
  403,
);

// 5. Taking the plan off gives everything back.
await check(
  "admin quita el plan",
  call("/admin/agestyles/plans", {
    method: "POST",
    token: adminToken,
    body: { action: "assign", seller_id: sellerId, plan_id: null },
  }),
  200,
);
await check("sin plan otra vez: dirección web → 200", as("/vendor/agestyles/subdomain"), 200);
await check(
  "sin plan otra vez: cambiar modo de venta → 200",
  as("/vendor/agestyles/sales-mode", { method: "POST", body: { mode: "marketplace" } }),
  200,
);
await check(
  "sin plan otra vez: segundo producto → 201",
  as("/vendor/products", {
    method: "POST",
    body: { title: `Producto AG82 B ${email.slice(5, 13)}`, status: "draft" },
  }),
  201,
);

console.log(results.join("\n"));
console.log(failures ? `\n${failures} FALLO(S)` : "\nTODO OK");
process.exit(failures ? 1 : 0);
