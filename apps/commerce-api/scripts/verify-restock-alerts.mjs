import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/**
 * AG-164 over HTTP on disposable data: who can do what, only chosen products accept requests, one
 * customer never sees another's, and the demand the administration reads. Sending the aviso when
 * stock returns is covered by test/restock-alerts.test.mjs.
 */
const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true", "Disposable CI data only");
assert.equal(base, "http://127.0.0.1:19081", "Use the local disposable Mercur API only");
assert(key?.startsWith("pk_"), "Set the disposable publishable API key");

async function call(path, { method = "GET", token, body, expect = 200 } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "x-publishable-api-key": key,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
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

const { token: admin } = await call("/auth/user/emailpass", {
  method: "POST",
  body: {
    email: process.env.AGESTYLES_CI_ADMIN_EMAIL,
    password: process.env.AGESTYLES_CI_ADMIN_PASSWORD,
  },
});
const ana = await customer("ana");
const luis = await customer("luis");
const { products } = await call("/store/products?limit=1&fields=id,title,variants.id");
const product = products[0];
const body = { product_id: product.id, variant_id: product.variants[0].id };
const path = "/store/agestyles/restock-alerts";
const adminPath = "/admin/agestyles/restock-alerts";
const status = () => call(`/store/agestyles/restock-status/${product.id}`);

await call(path, { expect: 401 });
await call(path, { method: "POST", body, expect: 401 });
await call(adminPath, { expect: 401 });
await call(adminPath, {
  method: "POST",
  token: ana,
  body: { product_id: product.id, enabled: true },
  expect: [401, 403],
});

assert.equal((await status()).enabled, false);
await call(path, { method: "POST", token: ana, body, expect: 404 });
await call(adminPath, {
  method: "POST",
  token: admin,
  body: { product_id: product.id },
  expect: 400,
});
await call(adminPath, {
  method: "POST",
  token: admin,
  body: { product_id: product.id, enabled: true },
});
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

const row = (await call(adminPath, { token: admin })).products.find(
  (item) => item.id === product.id,
);
assert.deepEqual([row.enabled, row.waiting, row.total], [true, 2, 2]);
assert.deepEqual(
  (await call(`${path}/${body.variant_id}`, { method: "DELETE", token: ana })).requests,
  [],
);
await call(adminPath, {
  method: "POST",
  token: admin,
  body: { product_id: product.id, enabled: false },
});
assert.equal((await status()).enabled, false);
console.log("restock alerts over HTTP: ok");
