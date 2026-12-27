import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
const seededPassword = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
assert.equal(
  process.env.AGESTYLES_CI_DISPOSABLE,
  "true",
  "This verifier may only run against disposable CI data",
);
assert.equal(base, "http://127.0.0.1:19081", "Use the local disposable Mercur API only");
assert(key?.startsWith("pk_"), "Set the disposable publishable API key");
assert(seededPassword?.length >= 12, "Set the disposable seller password");
const database = new URL(process.env.DATABASE_URL ?? "");
assert.equal(
  database.hostname,
  "127.0.0.1",
  "Checkout writes are restricted to disposable loopback PostgreSQL",
);
assert.equal(
  database.port,
  "15472",
  "Checkout writes are restricted to disposable PostgreSQL port 15472",
);
assert.equal(
  database.pathname,
  "/agestyles_mercur_lab",
  "Checkout writes are restricted to the disposable Mercur database",
);

const runId = randomUUID();
const makeCustomer = async (label) => {
  const email = `${label}-${runId}@agestyles.example`;
  const password = `${randomUUID()}Aa1!`;
  const { token: registrationToken } = await expectStatus(
    "/auth/customer/emailpass/register",
    { method: "POST", body: { email, password } },
    [200, 201],
  );
  await expectStatus(
    "/store/customers",
    {
      method: "POST",
      token: registrationToken,
      body: { email, first_name: "CI", last_name: "Buyer" },
    },
    [200, 201],
  );
  return expectStatus(
    "/auth/customer/emailpass",
    { method: "POST", body: { email, password } },
    [200],
  ).then(({ token }) => token);
};

async function request(
  path,
  { method = "GET", token, body, idempotencyKey, headers: extraHeaders = {} } = {},
) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "x-publishable-api-key": key,
      ...extraHeaders,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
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
    `${options?.method ?? "GET"} ${path}: expected ${acceptable.join(" or ")}, got ${result.status} (${result.data?.message ?? result.data?.code ?? "no body"})`,
  );
  return result.data;
}

const ownerToken = await makeCustomer("checkout-owner");
const otherToken = await makeCustomer("checkout-other");
const { regions } = await expectStatus("/store/regions", {}, 200);
const region = regions.find(({ currency_code }) => currency_code === "eur");
assert(region?.id, "The seeded EUR region is required");
const { sellers } = await expectStatus("/store/sellers?fields=id,handle", {}, 200);
const sellerA = sellers.find(({ handle }) => handle === "agestyles-lab-a2");
const sellerB = sellers.find(({ handle }) => handle === "agestyles-lab-b2");
assert(
  sellerA?.id && sellerB?.id && sellerA.id !== sellerB.id,
  "Two distinct seeded sellers are required",
);

async function availableOffer(sellerId, sku) {
  const query = new URLSearchParams({
    region_id: region.id,
    seller_id: sellerId,
    limit: "100",
    fields: "+in_stock,+calculated_price,*seller",
  });
  const { offers } = await expectStatus(`/store/offers?${query}`, {}, 200);
  const offer = offers.find((item) => item.sku === sku && item.in_stock);
  assert(offer?.id, `An available seeded offer ${sku} is required`);
  return offer;
}

const offerA = await availableOffer(sellerA.id, "AGESTYLES-LAB-A2-COMMON-01");
const offerB = await availableOffer(sellerB.id, "AGESTYLES-LAB-B2-COMMON-02");
const { cart } = await expectStatus(
  "/store/carts",
  {
    method: "POST",
    token: ownerToken,
    body: { region_id: region.id },
  },
  200,
);
for (const offer of [offerA, offerB]) {
  await expectStatus(
    `/store/carts/${cart.id}/line-items?fields=%2Bitems.*`,
    {
      method: "POST",
      token: ownerToken,
      body: { offer_id: offer.id, quantity: offer.id === offerA.id ? 3 : 1 },
    },
    200,
  );
}
await expectStatus(
  `/store/carts/${cart.id}`,
  {
    method: "POST",
    token: ownerToken,
    body: {
      email: `checkout-owner-${runId}@agestyles.example`,
      shipping_address: {
        first_name: "CI",
        last_name: "Buyer",
        address_1: "Calle de prueba 1",
        city: "Madrid",
        postal_code: "28001",
        country_code: "es",
      },
    },
  },
  200,
);
const { shipping_options: shippingBySeller } = await expectStatus(
  `/store/shipping-options?cart_id=${cart.id}`,
  { token: ownerToken },
  200,
);
for (const seller of [sellerA, sellerB]) {
  const option = shippingBySeller[seller.id]?.[0];
  assert(option?.id, `A shipping option for ${seller.id} is required`);
  await expectStatus(
    `/store/carts/${cart.id}/shipping-methods`,
    {
      method: "POST",
      token: ownerToken,
      body: { option_id: option.id },
    },
    200,
  );
}
const { payment_collection: collection } = await expectStatus(
  "/store/payment-collections",
  {
    method: "POST",
    token: ownerToken,
    body: { cart_id: cart.id },
  },
  200,
);
await expectStatus(
  `/store/payment-collections/${collection.id}/payment-sessions`,
  {
    method: "POST",
    token: ownerToken,
    body: { provider_id: "pp_system_default" },
  },
  200,
);
const idempotencyKey = randomUUID();
const { quote } = await expectStatus(
  "/store/order-quotes",
  {
    method: "POST",
    token: ownerToken,
    idempotencyKey,
    body: { cart_id: cart.id },
  },
  201,
);
assert.deepEqual(
  [...quote.seller_ids].sort(),
  [sellerA.id, sellerB.id].sort(),
  "The quote must include both sellers",
);
const acceptQuote = () =>
  expectStatus(
    `/store/order-quotes/${quote.id}/accept`,
    {
      method: "POST",
      token: ownerToken,
      idempotencyKey: randomUUID(),
      body: { revision: quote.revision },
    },
    200,
  );
const [accepted, concurrentAcceptance] = await Promise.all([acceptQuote(), acceptQuote()]);
const { order_group_id: groupId, orders } = accepted;
assert.equal(concurrentAcceptance.order_group_id, groupId);
assert.deepEqual(
  concurrentAcceptance.orders.map(({ id }) => id).sort(),
  orders.map(({ id }) => id).sort(),
  "Concurrent acceptance must return the same child orders",
);
assert(
  groupId && orders?.length === 2,
  "Mixed checkout must create one group with two seller orders",
);
assert.deepEqual(orders.map(({ seller_id }) => seller_id).sort(), [sellerA.id, sellerB.id].sort());

const chatPath = "/store/agestyles/buyer-chat";
const askChat = (message, token) =>
  expectStatus(chatPath, { method: "POST", token, body: { message } }, 200);

const guestChat = await askChat("¿Dónde está mi pedido?");
assert.equal(guestChat.requiresLogin, true);
assert.equal(guestChat.orders, undefined);
const faqChat = await askChat("¿Cuáles son las formas de pago?");
assert.match(faqChat.answer, /opciones para tu compra/);
const orderQuestion = `Estado de mi pedido ${orders[0].id}`;
const ownerChat = await askChat(orderQuestion, ownerToken);
assert.deepEqual(
  ownerChat.orders?.map(({ id }) => id),
  [orders[0].id],
  "The authenticated buyer chat returns the requested owned order",
);
const shownReference = ownerChat.orders[0].label.match(/#(\d+)$/)?.[1];
assert(shownReference, "The owned order has a display reference");
const byReference = await askChat(`Estado de mi pedido #${shownReference}`, ownerToken);
assert.deepEqual(byReference.orders, ownerChat.orders);
const otherChat = await askChat("Estado de mis pedidos", otherToken);
assert.equal(otherChat.orders, undefined, "A separate synthetic buyer sees no orders");

const ownedTracking = await expectStatus(
  `/store/orders/${orders[0].id}/tracking`,
  { token: ownerToken },
  200,
);
assert(
  ownedTracking.tracking?.order_id === orders[0].id,
  "The buyer must be able to read tracking for their order",
);
const foreignTracking = await request(`/store/orders/${orders[0].id}/tracking`, {
  token: otherToken,
});
assert.equal(
  foreignTracking.status,
  404,
  "A different buyer must receive the same not-found response",
);
assert.equal(
  foreignTracking.data?.tracking,
  undefined,
  "A different buyer must not receive any order tracking data",
);

const sellerOrder = orders.find(({ seller_id }) => seller_id === sellerA.id);
assert(sellerOrder?.id, "The mixed checkout must include the A2 seller order");
const { token: sellerToken } = await expectStatus(
  "/auth/member/emailpass",
  {
    method: "POST",
    body: { email: "seller@mercur.dev", password: seededPassword },
  },
  200,
);
const sellerHeaders = {
  authorization: `Bearer ${sellerToken}`,
  "x-seller-id": sellerA.id,
};
const { stock_locations: stockLocations } = await expectStatus(
  "/vendor/stock-locations?limit=50&fields=id,name",
  { headers: { ...sellerHeaders, "x-publishable-api-key": key } },
  200,
);
assert(stockLocations?.[0]?.id, "The A2 seller needs a stock location");
const { order: sellerOrderDetail } = await expectStatus(
  `/vendor/orders/${sellerOrder.id}?fields=id,status,items.id,items.quantity,fulfillments.canceled_at,fulfillments.items.line_item_id,fulfillments.items.quantity`,
  { headers: { ...sellerHeaders, "x-publishable-api-key": key } },
  200,
);
const fulfillmentItems = (sellerOrderDetail?.items ?? []).map(({ id, quantity }) => ({
  id,
  quantity,
}));
const fulfillmentPath = `/vendor/agestyles/orders/${sellerOrder.id}/fulfillments`;
assert.equal(fulfillmentItems.length, 1, "The A2 fixture must contain one order line");
const [line] = fulfillmentItems;
assert.equal(Number(line.quantity), 3, "The A2 fixture must contain three units");

async function deliverUnits(quantity) {
  const { fulfillment } = await expectStatus(
    fulfillmentPath,
    {
      method: "POST",
      headers: sellerHeaders,
      body: { location_id: stockLocations[0].id, items: [{ id: line.id, quantity }] },
    },
    201,
  );
  assert(fulfillment?.id, "The owner must create a fulfillment");
  for (const action of ["ready", "dispatch", "deliver"]) {
    await expectStatus(
      fulfillmentPath,
      { method: "POST", headers: sellerHeaders, body: { action, fulfillment_id: fulfillment.id } },
      200,
    );
  }
}

async function expectDeliveredUnits(quantity) {
  const { tracking } = await expectStatus(
    `/store/orders/${sellerOrder.id}/tracking`,
    { token: ownerToken },
    200,
  );
  const trackingLine = tracking.lines.find((item) => item.line_item_id === line.id);
  const expectedStage = quantity === 3 ? "delivered" : "partially_shipped";
  assert.equal(trackingLine?.quantity, 3);
  assert.equal(trackingLine.delivered_quantity, quantity);
  assert.equal(trackingLine.status, expectedStage);
  assert.equal(tracking.status, expectedStage);
}

await deliverUnits(1);
await expectDeliveredUnits(1);
await deliverUnits(2);
await expectDeliveredUnits(3);

const { token: otherSellerToken } = await expectStatus(
  "/auth/member/emailpass",
  {
    method: "POST",
    body: { email: "kickz@mercur.dev", password: seededPassword },
  },
  200,
);
const otherSellerHeaders = {
  authorization: `Bearer ${otherSellerToken}`,
  "x-seller-id": sellerB.id,
};
const { stock_locations: otherSellerLocations } = await expectStatus(
  "/vendor/stock-locations?limit=50&fields=id,name",
  { headers: otherSellerHeaders },
  200,
);
assert(otherSellerLocations?.[0]?.id, "The B2 seller needs a stock location");
const foreignLocationFulfillment = await request(fulfillmentPath, {
  method: "POST",
  headers: sellerHeaders,
  body: { location_id: otherSellerLocations[0].id, items: fulfillmentItems },
});
assert.equal(
  foreignLocationFulfillment.status,
  404,
  "A seller must not use another seller's stock location",
);
await expectStatus(
  fulfillmentPath,
  {
    method: "POST",
    headers: { ...sellerHeaders, "x-publishable-api-key": key },
    body: { location_id: stockLocations[0].id, items: fulfillmentItems },
  },
  400,
);
const foreignSellerFulfillment = await request(
  `/vendor/agestyles/orders/${sellerOrder.id}/fulfillments`,
  {
    method: "POST",
    headers: {
      ...sellerHeaders,
      "x-seller-id": sellerB.id,
      "x-publishable-api-key": key,
    },
    body: { location_id: stockLocations[0].id, items: fulfillmentItems },
  },
);
assert.equal(foreignSellerFulfillment.status, 403, "Another seller must not fulfill this order");

console.log(
  "PASS: two-seller checkout creates isolated child orders; buyer tracking is owned; partial and final delivery reflect buyer line quantities; fulfillment is location-scoped and cannot exceed the order",
);

// The second child is still unpaid and reserved. Cancel only that child's
// units, keeping the first child's delivery and the cart authorization intact.
const secondOrder = orders.find(({ seller_id }) => seller_id === sellerB.id);
const cancelPath = (id) => `/vendor/agestyles/orders/${id}/cancel`;
const cancelRequest = (headers) => ({ method: "POST", headers, body: {} });
await expectStatus(cancelPath(sellerOrder.id), cancelRequest(sellerHeaders), 400);
await expectStatus(cancelPath(secondOrder.id), cancelRequest(sellerHeaders), 404);
await expectStatus(
  `/vendor/orders/${secondOrder.id}/cancel`,
  cancelRequest(otherSellerHeaders),
  403,
);

async function inventoryForSecondOrder() {
  const { inventory_items: items } = await expectStatus(
    "/vendor/inventory-items?limit=100&fields=id,sku,location_levels.location_id,location_levels.stocked_quantity,location_levels.reserved_quantity",
    { headers: otherSellerHeaders },
    200,
  );
  const item = items.find(({ sku }) => sku === offerB.sku);
  assert(item?.location_levels?.length, "B2 offer stock is required");
  return item.location_levels.reduce(
    (total, level) => ({
      stock: total.stock + Number(level.stocked_quantity),
      reserved: total.reserved + Number(level.reserved_quantity),
    }),
    { stock: 0, reserved: 0 },
  );
}

const before = await inventoryForSecondOrder();
assert(before.reserved >= 1, "The second child must reserve the purchased unit");
const { order: secondDetail } = await expectStatus(
  `/vendor/orders/${secondOrder.id}?fields=id,items.id,items.quantity`,
  { headers: otherSellerHeaders },
  200,
);
await expectStatus(
  `/vendor/agestyles/orders/${secondOrder.id}/fulfillments`,
  {
    method: "POST",
    headers: otherSellerHeaders,
    body: {
      location_id: otherSellerLocations[0].id,
      items: secondDetail.items.map(({ id, quantity }) => ({ id, quantity })),
    },
  },
  201,
);
assert.deepEqual(await inventoryForSecondOrder(), {
  stock: before.stock - 1,
  reserved: before.reserved - 1,
});
const cancel = () =>
  expectStatus(cancelPath(secondOrder.id), cancelRequest(otherSellerHeaders), 200);
const attempts = await Promise.all([cancel(), cancel()]);
assert.deepEqual(attempts.map(({ changed }) => changed).sort(), [false, true]);
assert.deepEqual(await inventoryForSecondOrder(), {
  stock: before.stock,
  reserved: before.reserved - 1,
});
const { tracking: canceledTracking } = await expectStatus(
  `/store/orders/${secondOrder.id}/tracking`,
  { token: ownerToken },
  200,
);
assert.equal(canceledTracking.status, "canceled");
assert.equal(canceledTracking.lines[0].status, "canceled");
await expectStatus(
  `/store/orders/${secondOrder.id}/manual-payments`,
  {
    method: "POST",
    token: ownerToken,
    body: { amount: 1, currency_code: "eur", method: "deposit", reference: runId },
  },
  400,
);
await expectDeliveredUnits(3);
const { order: firstOrder } = await expectStatus(
  `/vendor/orders/${sellerOrder.id}?fields=id,status,payment_status`,
  { headers: sellerHeaders },
  200,
);
assert.notEqual(firstOrder.status, "canceled");
assert.equal(firstOrder.payment_status, "authorized");
console.log(
  "PASS: seller cancellation releases its reservation exactly once and preserves the other order",
);
