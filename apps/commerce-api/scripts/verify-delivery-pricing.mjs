import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/**
 * AG-77 over HTTP on the disposable lab: home delivery priced by municipality, by distance or
 * fixed (scenario = argv[2], after `setup-delivery-lab.ts` put the lab in that mode), through
 * the shipping options route, adding the method to the cart and changing the address.
 */
const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
const scenario = process.argv[2];
assert.equal(base, "http://127.0.0.1:19081", "Use the local disposable Mercur API only");
assert(key?.startsWith("pk_"), "Set the disposable publishable API key");
assert(["municipality", "distance", "fixed"].includes(scenario), "Pass a scenario");

async function request(path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "x-publishable-api-key": key,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data;
  try {
    data = await response.json();
  } catch {
    data = undefined;
  }
  return { status: response.status, data };
}
async function expectStatus(path, options, expected) {
  const result = await request(path, options);
  const acceptable = Array.isArray(expected) ? expected : [expected];
  assert(
    acceptable.includes(result.status),
    `${options?.method ?? "GET"} ${path}: expected ${acceptable.join(" or ")}, got ${result.status} (${result.data?.message ?? "no body"})`,
  );
  return result.data;
}

const runId = randomUUID();
const email = `delivery-${runId}@agestyles.example`;
const password = `${randomUUID()}Aa1!`;
const { token: registration } = await expectStatus(
  "/auth/customer/emailpass/register",
  { method: "POST", body: { email, password } },
  [200, 201],
);
await expectStatus(
  "/store/customers",
  { method: "POST", token: registration, body: { email, first_name: "CI", last_name: "Buyer" } },
  [200, 201],
);
const { token } = await expectStatus(
  "/auth/customer/emailpass",
  { method: "POST", body: { email, password } },
  200,
);

const { regions } = await expectStatus("/store/regions", {}, 200);
const region = regions.find(({ currency_code }) => currency_code === "eur");
const { sellers } = await expectStatus("/store/sellers?fields=id,handle", {}, 200);
const sellerA = sellers.find(({ handle }) => handle === "agestyles-lab-a2");
const sellerB = sellers.find(({ handle }) => handle === "agestyles-lab-b2");
assert(region?.id && sellerA?.id && sellerB?.id, "The seeded region and sellers are required");

async function offer(sellerId, sku) {
  const query = new URLSearchParams({
    region_id: region.id,
    seller_id: sellerId,
    limit: "100",
    fields: "+in_stock,+calculated_price,*seller",
  });
  const { offers } = await expectStatus(`/store/offers?${query}`, {}, 200);
  const found = offers.find((item) => item.sku === sku && item.in_stock);
  assert(found?.id, `An available offer ${sku} is required`);
  return found;
}
const offerA = await offer(sellerA.id, "AGESTYLES-LAB-A2-COMMON-01");
const offerB = await offer(sellerB.id, "AGESTYLES-LAB-B2-COMMON-02");
const { cart } = await expectStatus(
  "/store/carts",
  { method: "POST", token, body: { region_id: region.id } },
  200,
);
for (const item of [offerA, offerB]) {
  await expectStatus(
    `/store/carts/${cart.id}/line-items?fields=%2Bitems.*`,
    { method: "POST", token, body: { offer_id: item.id, quantity: 1 } },
    200,
  );
}

const address = (city, location) => ({
  first_name: "CI",
  last_name: "Buyer",
  address_1: "Calle de prueba 1",
  city,
  country_code: "es",
  ...(location ? { metadata: { location } } : {}),
});
const setAddress = (city, location) =>
  expectStatus(
    `/store/carts/${cart.id}?fields=%2Bshipping_methods.*,%2Bshipping_total`,
    { method: "POST", token, body: { email, shipping_address: address(city, location) } },
    200,
  );
const optionsFor = async (sellerId) => {
  const { shipping_options } = await expectStatus(
    `/store/agestyles/shipping-options?cart_id=${cart.id}`,
    { token },
    200,
  );
  const all = shipping_options[sellerId] ?? [];
  return {
    standard: all.find((option) => option.type?.code === "standard"),
    delivery: all.find((option) => option.type?.code === "delivery"),
  };
};
const addDelivery = (option, expected = 200) =>
  request(`/store/carts/${cart.id}/shipping-methods`, {
    method: "POST",
    token,
    body: { option_id: option.id },
  }).then((result) => {
    assert.equal(result.status, expected, `add ${option.id}: ${result.data?.message}`);
    return result.data;
  });
const refetch = async () =>
  (
    await expectStatus(
      `/store/carts/${cart.id}?fields=%2Bshipping_methods.*,%2Bshipping_total`,
      { token },
      200,
    )
  ).cart;
const methodAmounts = (current) =>
  (current.shipping_methods ?? []).map((method) => Number(method.amount)).sort((a, b) => a - b);

if (scenario === "municipality") {
  await setAddress("Playa");
  let a = await optionsFor(sellerA.id);
  let b = await optionsFor(sellerB.id);
  assert.equal(a.standard?.amount, 7, "Flat options keep their own price");
  assert.equal(a.delivery?.amount, 3, "Marketplace price for Playa");
  assert.equal(b.delivery?.amount, 6, "Store B uses its own price for Playa");
  await addDelivery(a.delivery);
  await addDelivery(b.delivery);
  assert.deepEqual(methodAmounts(await refetch()), [3, 6]);

  // Moving to Cerro reprices store A and drops store B, which does not deliver there.
  await setAddress("Cerro");
  assert.deepEqual(
    methodAmounts(await refetch()),
    [2],
    "Changing the address reprices the methods",
  );
  a = await optionsFor(sellerA.id);
  b = await optionsFor(sellerB.id);
  assert.equal(a.delivery.amount, 2);
  assert.equal(b.delivery.delivery_unavailable, "municipality_not_covered");
  await addDelivery(b.delivery, 400);

  await setAddress("Regla");
  assert.deepEqual(methodAmounts(await refetch()), [], "No coverage removes the method");
  a = await optionsFor(sellerA.id);
  assert.equal(a.delivery.delivery_unavailable, "municipality_not_covered");
  await setAddress("Ciudad de Madrid");
  a = await optionsFor(sellerA.id);
  assert.equal(a.delivery.delivery_unavailable, "no_municipality");
} else if (scenario === "distance") {
  const miramar = { lat: 23.1175, lng: -82.4241 };
  await setAddress("Playa");
  let a = await optionsFor(sellerA.id);
  assert.equal(a.delivery.delivery_unavailable, "no_location", "Distance needs a point");
  await setAddress("Playa", miramar);
  a = await optionsFor(sellerA.id);
  const b = await optionsFor(sellerB.id);
  // Capitolio → Miramar is about 6,9 km: 1 + 0,5 × km for the marketplace; store B is at the
  // address itself (0 km) and charges its own base of 2.
  assert(
    a.delivery.amount > 4 && a.delivery.amount < 4.8,
    `A distance price: ${a.delivery.amount}`,
  );
  assert.equal(b.delivery.amount, 2, "Store B own price at 0 km");
  await addDelivery(a.delivery);
  assert.deepEqual(methodAmounts(await refetch()), [a.delivery.amount]);
  await setAddress("Playa", { lat: 23.4, lng: -82.0 });
  a = await optionsFor(sellerA.id);
  assert.equal(a.delivery.delivery_unavailable, "too_far");
} else {
  await setAddress("Playa");
  const a = await optionsFor(sellerA.id);
  const b = await optionsFor(sellerB.id);
  assert.equal(a.delivery.amount, 5, "Fixed mode keeps the option's own price");
  assert.equal(b.delivery.amount, 5);
  await addDelivery(a.delivery);
  assert.deepEqual(methodAmounts(await refetch()), [5]);
}
console.log(`delivery pricing (${scenario}): ok`);
