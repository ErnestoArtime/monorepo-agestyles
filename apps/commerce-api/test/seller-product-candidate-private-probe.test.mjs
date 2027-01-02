import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import "./fixtures/relative-ts.mjs";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@medusajs/framework/utils")
      return {
        url: "data:text/javascript,export class MedusaError extends Error{}",
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const { readCandidatePrivateFacts } =
  await import("../src/lib/seller-product-candidate-private-probe.ts");
const base = { status: "published", archived: false, authored: false, categories: [] };
const data = [
  {
    ...base,
    id: "p1",
    title: "Camiseta",
    variants: [{ id: "v1", title: "M", masterSku: null, ownSku: "A-1", offerCount: 1 }],
  },
  {
    ...base,
    id: "p2",
    title: "Draft",
    status: "draft",
    authored: true,
    variants: [{ id: "v2", title: "Única", masterSku: "DSKU", ownSku: null, offerCount: 0 }],
  },
  {
    ...base,
    id: "p3",
    title: "Global",
    variants: [{ id: "v3", title: "L", masterSku: null, ownSku: null, offerCount: 0 }],
  },
  {
    ...base,
    id: "p4",
    title: "No stock",
    variants: [{ id: "v4", title: "XL", masterSku: null, ownSku: "A-4", offerCount: 1 }],
  },
];
function fixture({
  foreignOwner = false,
  foreignLevel = false,
  absentOffer = false,
  foreignOffer = false,
  conflictBase = false,
} = {}) {
  const queries = [];
  const port = async (q) => {
    queries.push(q);
    let rows = [];
    if (q.entity === "offer") {
      assert.deepEqual(q.filters, { seller_id: "A", product_id: ["p1", "p2", "p3", "p4"] });
      const withPrice = q.fields.includes("prices.amount"),
        withStock = q.fields.includes("inventory_item_link.inventory_item_id");
      rows = [
        {
          id: "o1",
          seller_id: foreignOffer ? "B" : "A",
          product_id: "p1",
          variant_id: "v1",
          sku: "A-1",
          ...(withPrice
            ? {
                product_variant: { price_set: { id: "ps1" } },
                prices: [
                  {
                    id: "base",
                    amount: 40,
                    currency_code: "usd",
                    price_rules: [{ attribute: "offer_id", value: "o1" }],
                  },
                  { id: "tier", amount: 36, currency_code: "usd", min_quantity: 3 },
                ],
              }
            : {}),
          ...(withStock ? { inventory_item_link: { inventory_item_id: "i1" } } : {}),
        },
        {
          id: "o4",
          seller_id: "A",
          product_id: "p4",
          variant_id: "v4",
          sku: "A-4",
          ...(withPrice ? { product_variant: { price_set: { id: "ps4" } }, prices: [] } : {}),
          ...(withStock ? { inventory_item_link: [] } : {}),
        },
      ];
      if (conflictBase && withPrice)
        rows[0].prices.push({
          id: "conflicting-base",
          amount: 41,
          currency_code: "usd",
          price_rules: [{ attribute: "offer_id", value: "o1" }],
        });
      if (absentOffer) rows.pop();
    } else if (q.entity === "product_variant") {
      assert.deepEqual(q.filters, { id: ["v2"] });
      rows = [
        {
          id: "v2",
          product_id: "p2",
          sku: "DSKU",
          product: { status: "draft" },
          inventory_items: [{ inventory_item_id: "i2" }, { inventory_item_id: "foreign-native" }],
        },
      ];
    } else if (q.entity === "inventory_level") {
      assert.deepEqual(q.filters, { inventory_item_id: ["i1", "i2"], location_id: ["l1"] });
      rows = [
        {
          id: "x1",
          inventory_item_id: "i1",
          location_id: foreignLevel ? "foreign" : "l1",
          stocked_quantity: 5,
          reserved_quantity: 2,
        },
        {
          id: "x2",
          inventory_item_id: "i2",
          location_id: "l1",
          stocked_quantity: 3,
          reserved_quantity: 0,
        },
      ];
    } else throw Error(q.entity);
    return {
      data: rows.slice(q.pagination.skip, q.pagination.skip + q.pagination.take),
      metadata: { count: rows.length, skip: q.pagination.skip },
    };
  };
  const links = async (q) => {
    queries.push(q);
    assert.equal(q.filters.seller_id, "A");
    if (q.entity === "stock_location_seller") return [{ seller_id: "A", stock_location_id: "l1" }];
    if (q.entity === "product_seller") {
      assert.deepEqual(q.filters.product_id, ["p2"]);
      return [{ seller_id: "A", product_id: "p2" }];
    }
    if (q.entity === "inventory_item_seller") {
      assert.deepEqual(q.filters.inventory_item_id, ["foreign-native", "i1", "i2"]);
      return [
        ...(foreignOwner ? [] : [{ seller_id: "A", inventory_item_id: "i1" }]),
        { seller_id: "A", inventory_item_id: "i2" },
      ];
    }
    throw Error(q.entity);
  };
  return { queries, port, links };
}
const run = (rights, f = fixture()) =>
  readCandidatePrivateFacts({ sellerId: "A", data, rights, ...f });
test("exact private base USD excludes tier, own location and native draft, unknown never zero", async () => {
  const f = fixture(),
    r = await run({ price: true, stock: true }, f);
  assert.deepEqual(
    r.rows.map((x) => [x.variant_id, x.price, x.available]),
    [
      ["v1", 40, 3],
      ["v4", null, null],
      ["v2", null, 3],
    ],
  );
  assert.deepEqual([...r.nativeDraftVariantIds], ["v2"]);
  assert.equal(r.ownGraph.length, 2);
  assert.ok(
    f.queries.every(
      (q) =>
        !q.fields.includes("inventory_item_link.inventory_item.location_levels.stocked_quantity"),
    ),
  );
});
test("price-only no private inventory item/warehouse/level reads", async () => {
  const f = fixture(),
    r = await run({ price: true, stock: false }, f);
  assert.deepEqual(
    r.rows.map((x) => [x.variant_id, x.price, x.available]),
    [
      ["v1", 40, null],
      ["v4", null, null],
    ],
  );
  assert.equal(f.queries.length, 1);
  assert.ok(f.queries.every((q) => q.fields.every((field) => !field.includes("inventory"))));
});
test("stock-only no private prices, native stock retained", async () => {
  const f = fixture(),
    r = await run({ price: false, stock: true }, f);
  assert.deepEqual(
    r.rows.map((x) => [x.variant_id, x.price, x.available]),
    [
      ["v1", null, 3],
      ["v4", null, null],
      ["v2", null, 3],
    ],
  );
  assert.ok(f.queries.every((q) => q.fields.every((field) => !field.includes("price"))));
});
test("foreign owner blocks level reads and foreign level fails closed", async () => {
  const f = fixture({ foreignOwner: true });
  await assert.rejects(run({ price: true, stock: true }, f), /not owned/);
  assert.ok(!f.queries.some((q) => q.entity === "inventory_level"));
  await assert.rejects(
    run({ price: true, stock: true }, fixture({ foreignLevel: true })),
    /Foreign level/,
  );
});
test("missing or foreign offer fails closed before private inventory reads", async () => {
  for (const opts of [{ absentOffer: true }, { foreignOffer: true }]) {
    const f = fixture(opts);
    await assert.rejects(run({ price: true, stock: true }, f));
    assert.ok(f.queries.length === 1);
  }
});

test("conflicting private base amounts cannot silently choose one", async () => {
  const f = fixture({ conflictBase: true });
  await assert.rejects(run({ price: true, stock: true }, f), /Conflicting private base prices/);
  assert.equal(f.queries.length, 1);
});
