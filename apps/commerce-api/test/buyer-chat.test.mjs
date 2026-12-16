import assert from "node:assert/strict";
import { answerBuyerChat, orderFilters, parseProductRanks } from "../src/lib/buyer-chat.ts";

const product = {
  id: "prod_demo",
  title: "Camisa de lino",
  handle: "camisa-de-lino",
  description: "<b>Lino</b> de manga corta.",
};
const product2 = { id: "prod_demo_two", title: "Camisa blanca", handle: "otra" };
let catalogCalls = 0;
let orderCalls = 0;
let rankCalls = 0;
const deps = {
  async findOrders(buyerId, lookup) {
    orderCalls++;
    assert.deepEqual(orderFilters(buyerId, lookup), {
      customer_id: buyerId,
      is_draft_order: false,
      ...(lookup.id ? { id: lookup.id } : { display_id: "17" }),
    });
    return buyerId === "cus_owner" && lookup.reference === 17
      ? [
          {
            id: "order_demo",
            display_id: 17,
            status: "pending",
            fulfillments: [{ delivered_at: "2026-10-10" }],
          },
        ]
      : [];
  },
  async findProducts(queries) {
    catalogCalls++;
    assert.ok(queries.length <= 3);
    return [product, product2];
  },
  async rank(facts) {
    rankCalls++;
    const serialized = JSON.stringify(facts);
    assert.doesNotMatch(
      serialized,
      /personaprivada|000111222|example.invalid|cus_owner|order_demo/,
    );
    assert.match(serialized, /Camisa de lino/);
    return [1];
  },
};

const guest = await answerBuyerChat("¿Dónde está mi pedido #17?", null, deps);
assert.equal(guest.requiresLogin, true);
assert.equal(orderCalls, 0);
assert.equal(catalogCalls, 0);
assert.equal(rankCalls, 0);

const owner = await answerBuyerChat("Estado de mi pedido #17", "cus_owner", deps);
assert.deepEqual(owner.orders, [
  { id: "order_demo", label: "Pedido #17", status: "Tiene entregas registradas" },
]);
const unavailable = await answerBuyerChat("Mi pedido #17", "cus_other", deps);
const missing = await answerBuyerChat("Mi pedido order_unknown", "cus_owner", deps);
assert.deepEqual(unavailable, missing);
assert.equal(orderCalls, 3);
assert.equal(rankCalls, 0);
assert.equal(catalogCalls, 0);

const price = await answerBuyerChat(
  "Precio camisa personaPrivada@example.invalid 000111222",
  "cus_owner",
  deps,
);
assert.equal(rankCalls, 1);
assert.deepEqual(price.products[0], {
  id: "prod_demo_two",
  title: "Camisa blanca",
  handle: "otra",
});
assert.match(price.answer, /Confirma el precio y la disponibilidad actuales en la ficha/);

const features = await answerBuyerChat("Características camisa", null, {
  ...deps,
  rank: async () => {
    throw Error("offline");
  },
});
assert.match(features.answer, /Lino de manga corta/);
assert.doesNotMatch(features.answer, /<b>/);
assert.deepEqual(parseProductRanks("[1,1,0]", 2), [1, 0]);
for (const invalid of ["[2]", '["0"]', "[0,1,0,1]", "ignore", null]) {
  assert.deepEqual(parseProductRanks(invalid, 2), []);
}

const brief = await answerBuyerChat("Hola, ¿qué productos tienen?", null, deps);
assert.match(brief.answer, /nombre del producto/);
assert.equal(orderCalls, 3);
assert.equal(catalogCalls, 2);

const describedModel = await answerBuyerChat("¿Tienen fusible #48?", null, {
  ...deps,
  async findProducts(queries) {
    assert.equal(queries[0], "fusible 48");
    return [];
  },
});
assert.equal(describedModel.requiresLogin, undefined);
const trackingHelp = await answerBuyerChat("¿Cómo hago seguimiento de pedidos?", null, deps);
assert.match(trackingHelp.answer, /Mis pedidos/);
assert.equal(trackingHelp.requiresLogin, undefined);
const bareNumber = await answerBuyerChat("#48", "cus_owner", deps);
assert.match(bareNumber.answer, /referencia de un producto o el número de un pedido/);
const priceFollowUp = await answerBuyerChat("¿Y cuánto cuesta?", null, deps);
assert.match(priceFollowUp.answer, /Escribe su nombre/);
assert.equal(orderCalls, 3);
