// AG-82: the life of a paid plan against a running Commerce API (never production): plans created,
// a store whose plan ran out (products hidden down to the «Gratis» limit), «Ya pagué» in USD,
// approval (plan extended, products shown again, a month for the store that invited it) and a
// rejection with its reason. Writes stores, products and plans: use a throwaway database copy.
// Run: BASE=http://127.0.0.1:<port> ADMIN_EMAIL=... ADMIN_PASSWORD=... node apps/commerce-api/scripts/verify-plan-billing.mjs
// Prints the ids the date-dependent part needs (`verify-plan-lifecycle` exec script).
import { randomBytes } from "node:crypto";
import { INITIAL_PLANS } from "@agestyles/domain/plans";

const base = process.env.BASE;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base ?? "") || base.endsWith(":19081")) {
  console.error(
    "BASE debe ser una API local de prueba (http://127.0.0.1:<puerto>), no la del laboratorio.",
  );
  process.exit(2);
}
const results = [];
let failures = 0;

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
  const json = await response.json().catch(() => null);
  return { status: response.status, json };
}
function check(label, ok, detail = "") {
  results.push(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : ` ${String(detail).slice(0, 300)}`}`);
  if (!ok) failures++;
}

const admin = (
  await call("/auth/user/emailpass", {
    method: "POST",
    body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
  })
).json.token;
const asAdmin = (path, options = {}) => call(path, { token: admin, ...options });

async function newStore(label) {
  const email = `ag82${label}-${randomBytes(3).toString("hex")}@example.com`;
  const password = randomBytes(10).toString("hex");
  const reg = await call("/auth/member/emailpass/register", {
    method: "POST",
    body: { email, password },
  });
  const created = await call("/vendor/sellers", {
    method: "POST",
    token: reg.json.token,
    body: {
      name: `AG82 ${label} ${email.slice(6, 12)}`,
      email,
      member_email: email,
      currency_code: "usd",
    },
  });
  const token = (
    await call("/auth/member/emailpass", { method: "POST", body: { email, password } })
  ).json.token;
  const id = created.json.seller.id;
  return {
    id,
    handle: created.json.seller.handle,
    as: (path, options = {}) => call(path, { token, seller: id, ...options }),
  };
}

// 1. The approved plans.
for (const plan of INITIAL_PLANS)
  await asAdmin("/admin/agestyles/plans", { method: "POST", body: { action: "save_plan", plan } });
const overview = (await asAdmin("/admin/agestyles/plans")).json;
check(
  "los 5 planes aprobados existen",
  ["gratis", "emprendedor", "negocio", "empresa", "prueba"].every((id) =>
    overview.plans.some((plan) => plan.id === id),
  ),
);
await asAdmin("/admin/agestyles/plans", {
  method: "POST",
  body: {
    action: "save_billing",
    usd_instructions: "Zelle a pagos@example.com",
    cup_instructions: "Transfermóvil a la tarjeta 9200 0000 0000 0000",
  },
});
check(
  "instrucciones de pago guardadas",
  (await asAdmin("/admin/agestyles/plans")).json.billing.cup_instructions.includes("Transfermóvil"),
);

// 2. A store invited by another, with 25 published products.
const inviter = await newStore("inv");
const store = await newStore("tienda");
const ids = [];
for (let i = 0; i < 25; i++) {
  const product = await store.as("/vendor/products", {
    method: "POST",
    body: { title: `AG82 producto ${i} ${store.id.slice(-6)}`, status: "draft" },
  });
  ids.push(product.json.product.id);
  await asAdmin(`/admin/products/${product.json.product.id}`, {
    method: "POST",
    body: { status: "published" },
  });
}
const published = async () => {
  const { json } = await asAdmin(
    `/admin/products?id[]=${ids.join("&id[]=")}&fields=id,status&limit=50`,
  );
  return json.products.filter((product) => product.status === "published").length;
};
check("25 productos publicados", (await published()) === 25, await published());
console.log(
  JSON.stringify({ STORE: store.id, INVITER: inviter.id, INVITER_HANDLE: inviter.handle }),
);

// 3. Its paid plan ran out two and a half months ago: «Gratis», 20 products shown.
const assigned = await asAdmin("/admin/agestyles/plans", {
  method: "POST",
  body: {
    action: "assign",
    seller_id: store.id,
    plan_id: "emprendedor",
    starts_at: "2026-08-01",
    ends_at: "2026-09-20",
  },
});
check("plan vencido asignado", assigned.status === 200, JSON.stringify(assigned.json));
const expired = (await store.as("/vendor/agestyles/plan")).json;
check(
  "la tienda ve su plan vencido y Gratis",
  expired.access?.expired === true &&
    expired.access.plan.name === "Gratis" &&
    expired.access.expired_plan?.name === "Emprendedor",
  JSON.stringify(expired.access),
);
check(
  "mes 3 sin pagar: 5 productos ocultos",
  expired.hidden_products === 5,
  expired.hidden_products,
);
check("quedan 20 publicados", (await published()) === 20, await published());
check(
  "Gratis no tiene cupones → 403",
  (await store.as("/vendor/agestyles/coupons")).status === 403,
);
check(
  "Gratis tiene WhatsApp → cambiar modo 200",
  (
    await store.as("/vendor/agestyles/sales-mode", {
      method: "POST",
      body: { mode: "marketplace" },
    })
  ).status === 200,
);
check(
  "límite de Gratis: no crea el producto 26 → 403",
  (
    await store.as("/vendor/products", {
      method: "POST",
      body: { title: `AG82 extra ${store.id}`, status: "draft" },
    })
  ).status === 403,
);
check(
  "se ofrecen Emprendedor y Negocio (Empresa la da la administración)",
  JSON.stringify(expired.payable.map((plan) => plan.id)) ===
    JSON.stringify(["emprendedor", "negocio"]),
  JSON.stringify(expired.payable.map((p) => p.id)),
);
check("precio anual de Emprendedor: 30 USD", expired.payable[0].annual.usd === 30);

// 4. The store chooses which products to keep, then pays.
const keep = await store.as("/vendor/agestyles/plan/keep", {
  method: "POST",
  body: { product_ids: ids.slice(0, 3) },
});
check(
  "elige productos que mantener",
  keep.status === 200 && keep.json.keep.length === 3,
  JSON.stringify(keep.json),
);
const kept = await asAdmin(
  `/admin/products?id[]=${ids.slice(0, 3).join("&id[]=")}&fields=id,status`,
);
check(
  "los elegidos siguen publicados",
  kept.json.products.every((product) => product.status === "published"),
);
const reported = await store.as("/vendor/agestyles/plan/payments", {
  method: "POST",
  body: {
    plan_id: "emprendedor",
    period: "monthly",
    currency: "usd",
    reference: "ZL-778899",
    note: "desde la cuenta de Ana",
  },
});
check(
  "«Ya pagué» → pago por revisar",
  reported.status === 200 &&
    reported.json.payments[0]?.status === "pending" &&
    reported.json.payments[0].amount === 3,
  JSON.stringify(reported.json?.payments?.[0] ?? reported.json),
);
check(
  "un segundo aviso de pago con uno pendiente → rechazado",
  (
    await store.as("/vendor/agestyles/plan/payments", {
      method: "POST",
      body: { plan_id: "emprendedor", period: "monthly", currency: "usd", reference: "otra" },
    })
  ).status >= 400,
);
check(
  "referencia vacía → 400 en español",
  /referencia/.test(
    (
      await inviter.as("/vendor/agestyles/plan/payments", {
        method: "POST",
        body: { plan_id: "emprendedor", period: "monthly", currency: "usd", reference: "" },
      })
    ).json?.message ?? "",
  ),
);
const pending = (await asAdmin("/admin/agestyles/plans")).json.payments.find(
  (payment) => payment.seller_id === store.id,
);
check("la administración ve el pago por revisar", !!pending && pending.reference === "ZL-778899");

// The store came through the inviter's link (what the registration records).
await asAdmin(`/admin/sellers/${store.id}`, {
  method: "POST",
  body: { metadata: { agestyles_referral: { by: inviter.id, at: new Date().toISOString() } } },
});

// 5. Approval: plan extended a month from today, products back, a month for the inviter.
const approved = await asAdmin("/admin/agestyles/plans", {
  method: "POST",
  body: {
    action: "decide_payment",
    seller_id: store.id,
    payment_id: pending.id,
    decision: "approve",
  },
});
check("pago aprobado", approved.status === 200, JSON.stringify(approved.json));
const after = (await store.as("/vendor/agestyles/plan")).json;
const days = (new Date(after.access.ends_at).getTime() - Date.now()) / 86_400_000;
check(
  "plan activo de nuevo, un mes desde hoy",
  after.access.expired === false &&
    after.access.plan.name === "Emprendedor" &&
    days > 27 &&
    days < 32,
  `${after.access.plan.name} ${after.access.ends_at}`,
);
check(
  "los 25 productos vuelven a verse",
  (await published()) === 25 && after.hidden_products === 0,
  `${await published()} / ${after.hidden_products}`,
);
check("cupones de nuevo disponibles", (await store.as("/vendor/agestyles/coupons")).status === 200);
const inviterPlan = (await inviter.as("/vendor/agestyles/plan")).json;
check(
  "quien invitó ganó un mes (sin plan: queda como crédito)",
  inviterPlan.credit_months === 1,
  inviterPlan.credit_months,
);

// 6. A rejected payment keeps its reason.
const second = await store.as("/vendor/agestyles/plan/payments", {
  method: "POST",
  body: { plan_id: "negocio", period: "annual", currency: "usd", reference: "ZL-1" },
});
check(
  "segundo pago (Negocio anual, 60 USD)",
  second.json?.payments?.[0]?.amount === 60,
  JSON.stringify(second.json?.payments?.[0]),
);
const secondId = second.json.payments[0].id;
check(
  "rechazar sin motivo → 400",
  (
    await asAdmin("/admin/agestyles/plans", {
      method: "POST",
      body: {
        action: "decide_payment",
        seller_id: store.id,
        payment_id: secondId,
        decision: "reject",
        reason: "",
      },
    })
  ).status === 400,
);
await asAdmin("/admin/agestyles/plans", {
  method: "POST",
  body: {
    action: "decide_payment",
    seller_id: store.id,
    payment_id: secondId,
    decision: "reject",
    reason: "No llegó la transferencia",
  },
});
const rejected = (await store.as("/vendor/agestyles/plan")).json.payments.find(
  (payment) => payment.id === secondId,
);
check(
  "la tienda ve el rechazo con su motivo",
  rejected?.status === "rejected" && rejected.reason === "No llegó la transferencia",
);
check(
  "el rechazo no cambia el plan",
  (await store.as("/vendor/agestyles/plan")).json.access.plan.name === "Emprendedor",
);

console.log(results.join("\n"));
console.log(failures ? `\n${failures} FALLO(S)` : "\nTODO OK");
process.exit(failures ? 1 : 0);
