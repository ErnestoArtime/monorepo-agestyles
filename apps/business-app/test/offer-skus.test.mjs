import assert from "node:assert/strict";
import { test } from "node:test";
import { addStoreOffers, loadOfferIndex } from "../lib/offer-skus.ts";

const offer = (product_id, variant_id, price, available) => ({
  product_id,
  variant_id,
  sku: `sku-${variant_id}`,
  price,
  currency_code: "usd",
  available,
});
const empty = () => ({
  skus: new Map(),
  prices: new Map(),
  stock: new Map(),
  variantStock: new Map(),
  unattributed: new Set(),
});

test("a draft shows its saved price and units; without a price it stays without one", () => {
  const { prices, stock, skus } = addStoreOffers(empty(), [
    offer("jeans", "30", 25, 2),
    offer("blusa", "S", 12, 1),
    offer("blusa", "M", 10, 0),
    offer("blusa", "L", 10, null),
    offer("gorra", "u", null, 0),
  ]);
  assert.deepEqual(prices.get("jeans"), { amount: 25, currency_code: "usd", from: false });
  assert.deepEqual(prices.get("blusa"), { amount: 10, currency_code: "usd", from: true });
  assert.equal(prices.has("gorra"), false);
  assert.deepEqual([stock.get("jeans"), stock.get("blusa"), stock.get("gorra")], [2, 1, 0]);
  assert.equal(skus.get("30"), "sku-30");
});

test("what buyers already see is not changed nor counted twice", () => {
  const index = empty();
  index.prices.set("jeans", { amount: 20, currency_code: "usd", from: false });
  index.stock.set("jeans", 2);
  index.variantStock.set("30", 2);
  const { prices, stock } = addStoreOffers(index, [offer("jeans", "30", 25, 2)]);
  assert.equal(prices.get("jeans").amount, 20);
  assert.equal(stock.get("jeans"), 2);
  assert.equal(addStoreOffers(index).prices.get("jeans").amount, 20);
});

test("variant stock combines public and draft rows without double counting", async () => {
  const index = await loadOfferIndex(
    async (path) =>
      path === "/store/regions"
        ? { regions: [] }
        : {
            offers: [
              { product_id: "p", product_variant: { id: "L" }, inventory_quantity: 2 },
              { product_id: "p", variant_id: "S", inventory_quantity: 0 },
            ],
          },
    "store",
  );
  const result = addStoreOffers(index, [
    offer("p", "L", 10, 2),
    offer("p", "XL", 10, 1),
    offer("draft", "M", null, 3),
    offer("draft", "XS", null, null),
  ]);
  assert.deepEqual(
    [...result.variantStock],
    [
      ["L", 2],
      ["S", 0],
      ["XL", 1],
      ["M", 3],
    ],
  );
  assert.equal(result.stock.get("p"), 3);
  assert.equal(result.stock.get("draft"), 3);
});

test("an anonymous public quantity is not added again when the store identifies its variant", async () => {
  const index = await loadOfferIndex(
    async (path) =>
      path === "/store/regions"
        ? { regions: [] }
        : { offers: [{ product_id: "p", inventory_quantity: 2 }] },
    "store",
  );
  const result = addStoreOffers(index, [offer("p", "L", 10, 2)]);
  assert.equal(result.stock.get("p"), 2);
  assert.equal(result.variantStock.get("L"), 2);
});

test("only confirmed public prices of in-stock variants enter a shared result", async () => {
  const prices = new Map();
  await loadOfferIndex(
    async (path) =>
      path === "/store/regions"
        ? { regions: [] }
        : {
            offers: [true, false, undefined, true].map((in_stock, i) => ({
              product_id: "p",
              variant_id: "v" + i,
              in_stock,
              calculated_price: i === 3 ? null : { currency_code: "usd", calculated_amount: 7 },
            })),
          },
    "seller",
    prices,
  );
  assert.deepEqual([...prices.keys()], ["v0"]);
});
