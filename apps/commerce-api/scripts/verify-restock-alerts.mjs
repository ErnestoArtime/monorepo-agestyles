import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/**
 * AG-164/AG-184 over HTTP on disposable data: each store manages only its own products, only chosen
 * products accept requests, one customer never sees another's, and the demand the store reads.
 * Sending the aviso when stock returns is covered by test/restock-alerts.test.mjs.
 */
const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
const seededPassword = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true", "Disposable CI data only");
assert.equal(base, "http://127.0.0.1:19081", "Use the local disposable Mercur API only");
assert(key?.startsWith("pk_"), "Set the disposable publishable API key");
assert(seededPassword, "Set the seeded sellers' password");

async function call(path, { method = "GET", token, seller, body, expect = 200 } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "x-publishable-api-key": key,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(seller ? { "x-seller-id": seller } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => undefined);
  assert(
    [expect].flat().includes(response.status),
    `${method} ${path}: ${response.status} ${data?.message ?? ""}`,
  );
  return data;
}

async function customer(label) {
  const email = `${label}-${randomUUID()}@agestyles.example`;
  const password = `${randomUUID()}Aa1!`;
  const { token } = await call("/auth/customer/emailpass/register", {
    method: "POST",
    body: { email, password },
  });
  await call("/store/customers", {
    method: "POST",
    token,
    body: { email, first_name: "CI", last_name: "Espera" },
  });
  return (await call("/auth/customer/emailpass", { method: "POST", body: { email, password } }))
    .token;
}

async function store(handle, email) {
  const { sellers } = await call("/store/sellers?fields=id,handle");
  const id = sellers.find((seller) => seller.handle === handle)?.id;
  assert(id, `The seeded store ${handle} is required`);
  const { token } = await call("/auth/member/emailpass", {
    method: "POST",
    body: { email, password: seededPassword },
  });
  return { token, seller: id };
}

const own = await store("agestyles-lab-a2", "seller@mercur.dev");
const foreign = await store("agestyles-lab-b2", "kickz@mercur.dev");
const ana = await customer("ana");
const luis = await customer("luis");
// The public catalogue can omit sold-out products and paginate before the lab offers.
const { offers } = await call(
  "/vendor/offers?limit=100&fields=id,sku,product_id,variant_id,seller_id",
  own,
);
const offer = offers.find((item) => item.sku === "AGESTYLES-LAB-A2-RESTOCK-01");
assert(offer?.product_id && offer.variant_id, "The A2 restock fixture is required");
assert.equal(offer.seller_id, own.seller);
const product = { id: offer.product_id };
const body = { product_id: offer.product_id, variant_id: offer.variant_id };
const path = "/store/agestyles/restock-alerts";
const storePath = "/vendor/agestyles/restock-alerts";
const status = () => call(`/store/agestyles/restock-status/${product.id}`);
const watch = (session, enabled, expect = 200) =>
  call(storePath, {
    method: "POST",
    ...session,
    body: { product_id: product.id, enabled },
    expect,
  });
const rowOf = async (session) =>
  (await call(storePath, session)).products.find((item) => item.id === product.id);

await call(path, { expect: 401 });
await call(path, { method: "POST", body, expect: 401 });
await call(storePath, { expect: 401 });
await watch({ token: ana, seller: own.seller }, true, [401, 403]);
// Another store: neither with its own session nor pretending to be the first one.
await watch(foreign, true, 404);
await watch({ token: foreign.token, seller: own.seller }, true, [401, 403]);
// The administration no longer has this list.
await call("/admin/agestyles/restock-alerts", { expect: [401, 404] });

// It is on by itself (AG-256) and each store decides its own: another one may still offer it.
await watch(own, false);
assert.equal((await rowOf(own)).enabled, false);
if (!(await status()).variant_ids.includes(body.variant_id))
  await call(path, { method: "POST", token: ana, body, expect: 404 });
await watch(own, undefined, 400);
await watch(own, true);
assert.equal((await status()).enabled, true);

await call(path, { method: "POST", token: ana, body: { ...body, variant_id: "x" }, expect: 400 });
await call(path, { method: "POST", token: ana, body });
assert.equal((await call(path, { method: "POST", token: ana, body })).requests.length, 1);
assert.deepEqual((await call(path, { token: luis })).requests, []);
assert.deepEqual(
  (await call(`${path}/${body.variant_id}`, { method: "DELETE", token: luis })).requests,
  [],
);
await call(path, { method: "POST", token: luis, body });

const row = await rowOf(own);
assert.deepEqual([row.enabled, row.waiting, row.total], [true, 2, 2]);
assert.equal(await rowOf(foreign), undefined);
assert.deepEqual(
  (await call(`${path}/${body.variant_id}`, { method: "DELETE", token: ana })).requests,
  [],
);
await watch(own, false);
assert.equal((await rowOf(own)).enabled, false);
console.log("restock alerts over HTTP: ok");
