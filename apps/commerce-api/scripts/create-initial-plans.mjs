// AG-82: creates the approved plans (Gratis, Emprendedor, Negocio, Empresa, Prueba) through the
// administration API. Without --apply it only lists what it would do. A plan that already exists
// is left as is (the administration may have edited it). No store is assigned a plan: stores
// without one keep everything, as decided for the official and demo stores.
// Run: BASE=<api url> ADMIN_EMAIL=... ADMIN_PASSWORD=... node apps/commerce-api/scripts/create-initial-plans.mjs [--apply]
import { INITIAL_PLANS } from "@agestyles/domain/plans";

const base = process.env.BASE?.replace(/\/+$/, "");
const apply = process.argv.includes("--apply");
if (!base || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
  console.error("Faltan BASE, ADMIN_EMAIL o ADMIN_PASSWORD.");
  process.exit(2);
}

async function call(path, { method = "GET", token, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(`${method} ${path} → ${response.status} ${json?.message ?? ""}`);
  return json;
}

const { token } = await call("/auth/user/emailpass", {
  method: "POST",
  body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
});
const { plans } = await call("/admin/agestyles/plans", { token });
const existing = new Set(plans.map((plan) => plan.id));

for (const plan of INITIAL_PLANS) {
  if (existing.has(plan.id)) {
    console.log(`= ${plan.name}: ya existe, no se toca.`);
    continue;
  }
  if (!apply) {
    console.log(`+ ${plan.name}: se crearía (${plan.modules.length} funciones).`);
    continue;
  }
  await call("/admin/agestyles/plans", {
    method: "POST",
    token,
    body: { action: "save_plan", plan },
  });
  console.log(`✔ ${plan.name}: creado.`);
}
if (!apply) console.log("\nNada escrito. Repite con --apply para crearlos.");
