import assert from "node:assert/strict";
import test from "node:test";
import {
  basePrice,
  parseSale,
  summarizeOffers,
  unpricedDraftStock,
  withBasePrice,
} from "../src/lib/product-sale-rules.ts";

const rule = { attribute: "offer_id", value: "offer_1" };
const prices = [
  { id: "p1", amount: 32, currency_code: "usd", price_rules: [rule] },
  { id: "p2", amount: 28, currency_code: "usd", min_quantity: 10, price_rules: [rule] },
  { id: "p3", amount: 9000, currency_code: "cup", price_rules: [rule] },
  {
    id: "p4",
    amount: 30,
    currency_code: "usd",
    price_rules: [rule, { attribute: "region_id", value: "reg_1" }],
  },
];

test("changing the price keeps the store's other prices", () => {
  assert.equal(basePrice(prices).id, "p1");
  const next = withBasePrice(prices, 35);
  assert.deepEqual(
    next.map(({ id, amount }) => [id, amount]),
    [
      ["p1", 35],
      ["p2", 28],
      ["p3", 9000],
      ["p4", 30],
    ],
  );
  assert.equal(next[1].min_quantity, 10);
  assert.deepEqual(next[3].rules, { region_id: "reg_1" });
  assert.deepEqual(withBasePrice([], 5), [{ amount: 5, currency_code: "usd" }]);
});

test("only valid prices and stock of the product's own variants are accepted", () => {
  const known = [{ id: "v1" }, { id: "v2" }];
  assert.deepEqual(parseSale([{ variant_id: "v1", price: 12.5, stock: 3 }], known), [
    { variant_id: "v1", price: 12.5, stock: 3 },
  ]);
  for (const bad of [
    [{ variant_id: "x", price: 1 }],
    [{ variant_id: "v1", price: 0 }],
    [{ variant_id: "v1", price: 1e-10 }],
    [{ variant_id: "v1", price: 1.234 }],
    [{ variant_id: "v1", price: Infinity }],
    [{ variant_id: "v1", price: 1, stock: -1 }],
    [
      { variant_id: "v1", price: 1 },
      { variant_id: "v1", price: 2 },
    ],
  ])
    assert.throws(() => parseSale(bad, known));
});

test("the store's list gets the base price and only the free units of its own warehouses", () => {
  const level = (location_id, stocked_quantity, reserved_quantity = 0) => ({
    location_id,
    stocked_quantity,
    reserved_quantity,
  });
  const offer = (variant_id, extra) => ({ product_id: "p", variant_id, sku: variant_id, ...extra });
  const link = (...location_levels) => ({ inventory_item: { location_levels } });
  assert.deepEqual(
    summarizeOffers(
      [
        offer("v1", { prices, inventory_item_link: [link(level("a", 5, 2), level("x", 9))] }),
        offer("v2", { prices: [], inventory_item_link: link(level("a", 1, 4)) }),
        offer("v3", {}),
      ],
      new Set(["a"]),
    ).map(({ price, available }) => [price, available]),
    [
      [32, 3],
      [null, 0],
      [null, null],
    ],
  );
});

test("borradores sin oferta: cuenta solo stock propio libre, sin duplicar tallas ni inventar precios", () => {
  const item = (id, location = "local", reserved = 1) => ({
    inventory_item_id: id,
    inventory: {
      location_levels: [
        { location_id: location, stocked_quantity: 3, reserved_quantity: reserved },
      ],
    },
  });
  const draft = { product_id: "jean", product: { status: "draft" }, inventory_items: [item("a")] };
  const rows = unpricedDraftStock(
    [
      { ...draft, id: "30", sku: "J-30", inventory_items: [item("a"), item("foreign")] },
      { ...draft, id: "31", inventory_items: [item("b", "local", 4)] },
      { ...draft, id: "priced" },
      { ...draft, id: "other", inventory_items: [item("foreign")] },
      { ...draft, id: "remote", inventory_items: [item("a", "remote")] },
      { ...draft, id: "ambiguous", inventory_items: [item("a"), item("b")] },
      { ...draft, id: "live", product: { status: "published" } },
    ],
    new Set(["priced"]),
    new Set(["a", "b"]),
    new Set(["local"]),
  );
  assert.deepEqual(
    rows.map(({ variant_id, price, available, sku }) => [variant_id, price, available, sku]),
    [
      ["30", null, 2, "J-30"],
      ["31", null, 0, null],
    ],
  );
});
