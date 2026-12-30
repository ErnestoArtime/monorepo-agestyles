import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const { basePrice, quantityPrices, withBasePrice, withTiers } =
  await import("../src/lib/product-sale-rules.ts");
const {
  catalogIndex,
  catalogMaxAge,
  catalogWithSoldOut,
  clearCatalogCache,
  parseCatalogQuery,
  queryCatalog,
} = await import("../src/lib/storefront-catalog.ts");

const price = (id, amount, extra = {}) => ({
  id,
  amount,
  currency_code: "usd",
  price_rules: [{ attribute: "offer_id", value: "offer_1" }],
  ...extra,
});

test("quantity prices change without touching the normal one or any other", () => {
  const prices = [
    price("tier", 17, { min_quantity: 5 }),
    price("base", 20),
    price("range", 18, { min_quantity: 2, max_quantity: 4 }),
  ];
  assert.equal(basePrice(prices).id, "base");
  assert.deepEqual(
    quantityPrices(prices).map(({ id }) => id),
    ["tier"],
  );
  assert.deepEqual(
    withTiers(prices, [
      { min_quantity: 5, amount: 16 },
      { min_quantity: 10, amount: 12 },
    ]).map(({ id, amount, min_quantity }) => [id, amount, min_quantity]),
    [
      ["base", 20, undefined],
      ["range", 18, 2],
      ["tier", 16, 5],
      [undefined, 12, 10],
    ],
  );
  assert.deepEqual(
    withTiers(prices, []).map(({ id }) => id),
    ["base", "range"],
  );
  assert.deepEqual(
    withBasePrice(prices, 25).map(({ amount }) => amount),
    [17, 25, 18],
  );
});

const start = Date.parse("2026-12-28T17:00:00Z");
const at = (seconds) => new Date(start + seconds * 1000).toISOString();

/** A store API whose only offer costs 16 on sale and 20 otherwise, as Medusa would price it. */
function storeApi(t, onSale) {
  return t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/store/products")
      return Response.json({ products: [{ id: "p", title: "Vestido", variants: [{ id: "v" }] }] });
    if (url.pathname === "/store/sellers") return Response.json({ sellers: [] });
    return Response.json({
      offers: [
        {
          id: "o",
          seller_id: "s",
          product_id: "p",
          variant_id: "v",
          in_stock: true,
          calculated_price: {
            calculated_amount: onSale() ? 16 : 20,
            original_amount: 20,
            currency_code: "usd",
          },
        },
      ],
    });
  });
}

test("the catalog cache never outlives the start or the end of a sale", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: start });
  clearCatalogCache();
  const api = storeApi(t, () => Date.now() >= start + 20_000 && Date.now() <= start + 40_000);
  const sale = { offer_id: "o", amount: 16, before: 20, starts_at: at(20), ends_at: at(40) };
  const read = async () => (await catalogIndex("reg", "pk", async () => [sale]))[0];

  assert.deepEqual([(await read()).price, (await read()).sale], [20, undefined]);
  assert.equal(catalogMaxAge("reg", "pk"), 20);
  const calls = api.mock.callCount();
  t.mock.timers.setTime(start + 15_000);
  await read();
  assert.equal(api.mock.callCount(), calls, "cached until something changes");

  t.mock.timers.setTime(start + 20_001);
  const running = await read();
  assert.equal(running.price, 16);
  assert.deepEqual(running.sale, { before: 20, ends_at: at(40) });
  assert.equal(running.on_sale, true);

  t.mock.timers.setTime(start + 40_001);
  const ended = await read();
  assert.deepEqual([ended.price, ended.sale, ended.on_sale], [20, undefined, undefined]);
});

test("a change of the store is read at once, and a sale Medusa does not charge is not shown", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: start });
  clearCatalogCache();
  let reduced = false;
  storeApi(t, () => reduced);
  const sale = { offer_id: "o", amount: 16, before: 20, starts_at: null, ends_at: at(9999) };
  const read = async () => (await catalogIndex("reg", "pk", async () => [sale]))[0];
  assert.equal((await read()).sale, undefined);
  reduced = true;
  assert.equal((await read()).price, 20, "still the copy");
  clearCatalogCache();
  assert.deepEqual((await read()).sale, { before: 20, ends_at: at(9999) });
  clearCatalogCache();
  const hidden = await catalogIndex("reg", "pk", async () => [{ ...sale, hide_end: true }]);
  assert.deepEqual(hidden[0].sale, { before: 20, ends_at: at(9999), hide_end: true });
  clearCatalogCache();
  const [ofStore] = await catalogWithSoldOut("reg", "pk", new Map(), "s", async () => [sale]);
  assert.deepEqual(ofStore.sale, { before: 20, ends_at: at(9999) });
});

test("«Rebajas» filters and is only offered when something is on sale", () => {
  const card = (id, extra) => ({
    id,
    title: id,
    price: 10,
    categories: [],
    colors: [],
    sizes: [],
    brand: null,
    sellers: [],
    ...extra,
  });
  const cards = [card("a", { on_sale: true }), card("b")];
  assert.equal(queryCatalog(cards, parseCatalogQuery({})).facets.on_sale, true);
  assert.deepEqual(
    queryCatalog(cards, parseCatalogQuery({ on_sale: "1" })).products.map(({ id }) => id),
    ["a"],
  );
  assert.equal(queryCatalog([card("b")], parseCatalogQuery({})).facets.on_sale, false);
});
