import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { readInventoryPage } = await import("../src/lib/inventory-page-reader.ts");

const q = {
  q: "",
  filters: {},
  stock: "all",
  facet: "size",
  breakdown: "warehouse",
  offset: 0,
  limit: 1,
};
const context = (
  sellerId = "a",
  permissions = { inventory_items: "view", products: "view", offers: "view" },
) => ({
  actorId: "member-" + sellerId,
  actorType: "member",
  sellerId,
  sellerMemberId: "membership-" + sellerId,
  permissionsEnforced: true,
  permissions,
});
function fixture({ extra = 0, noMetadata = false, foreign = false, mismatch = false } = {}) {
  const calls = [];
  const sellers = ["a", "b"];
  const products = sellers.map((s) => ({
    id: "p-" + s,
    title: "Private " + s,
    status: "draft",
    thumbnail: "/private-" + s + ".webp",
    categories: [{ name: "Category " + s }],
    variants: [{ id: "v-" + s, sku: "same", title: "M" }],
  }));
  const items = sellers.map((s) => ({
    id: "i-" + s,
    sku: "same",
    title: "private item " + s,
    variants: [{ id: "v-" + s, sku: "same", title: "M", product: { id: "p-" + s } }],
    location_levels: [
      { location_id: "w-" + s, stocked_quantity: 4, reserved_quantity: 1 },
      { location_id: "w-" + (s === "a" ? "b" : "a"), stocked_quantity: 90, reserved_quantity: 0 },
    ],
  }));
  if (mismatch) items[0].variants[0].product.id = "p-b";
  for (let n = 0; n < extra; n++)
    items.push({
      id: "extra-" + n,
      sku: "extra-" + n,
      location_levels: [
        { location_id: "w-a", stocked_quantity: n === 0 ? 0 : 1, reserved_quantity: 0 },
      ],
    });
  const sources = {
    inventory_item_seller: items.map((i) => ({
      seller_id: i.id === "i-b" ? "b" : "a",
      inventory_item_id: i.id,
    })),
    stock_location_seller: sellers.map((s) => ({ seller_id: s, stock_location_id: "w-" + s })),
    inventory_item: items,
    stock_location: sellers.map((s) => ({ id: "w-" + s, name: "Warehouse " + s })),
    product_seller: sellers.map((s) => ({ seller_id: s, product_id: "p-" + s })),
    product_change_action: [],
    product: products,
    product_variant: sellers.map((s) => ({
      id: "v-" + s,
      product_id: "p-" + s,
      title: "M",
      sku: "same",
    })),
    offer: sellers.map((s) => ({
      id: "o-" + s,
      seller_id: s,
      product_id: "p-" + s,
      variant_id: "v-" + s,
      sku: "same",
      inventory_item_link: { inventory_item_id: "i-" + s, required_quantity: 1 },
      prices: [{ id: "price-" + s, amount: s === "a" ? 7 : 99, currency_code: "usd" }],
    })),
  };
  return {
    calls,
    sources,
    ports: {
      async listSellerMembers(filters) {
        calls.push(["membership", filters]);
        return sellers
          .map((s) => ({ id: "membership-" + s, seller_id: s, member_id: "member-" + s }))
          .filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v));
      },
      async graph(input) {
        calls.push([input.entity, input.filters, input.fields, input.pagination]);
        const all = sources[input.entity];
        assert.ok(all, "unexpected entity");
        const data = all.filter((row) =>
          Object.entries(input.filters).every(([key, value]) =>
            Array.isArray(value)
              ? value.includes(row[key])
              : typeof value === "object"
                ? true
                : row[key] === value,
          ),
        );
        if (foreign && input.entity === "offer") data.push(sources.offer[1]);
        const { skip, take } = input.pagination;
        return {
          data: data.slice(skip, skip + take),
          ...(noMetadata ? {} : { metadata: { count: data.length, skip } }),
        };
      },
    },
  };
}

test("membership and inventory permission are checked before reading any data", async () => {
  const f = fixture();
  for (const invalid of [
    { ...context(), actorType: "user" },
    { ...context(), permissionsEnforced: false },
    context("a", { inventory_items: "none" }),
    { ...context(), actorId: "member-b" },
  ]) {
    await assert.rejects(readInventoryPage(invalid, f.ports, q));
  }
  assert.equal(f.calls.filter((c) => c[0] !== "membership").length, 0);
});

test("seller-specific item/warehouse/offer links and private product name are scoped before projection", async () => {
  const f = fixture();
  const a = await readInventoryPage(context(), f.ports, q);
  const b = await readInventoryPage(context("b"), f.ports, q);
  assert.equal(a.complete, true);
  assert.equal(a.totals.physical, 4);
  assert.equal(a.totals.available, 3);
  assert.equal(a.totals.value, 28);
  assert.equal(b.totals.value, 396);
  assert.match(JSON.stringify(a.groups), /Private a/);
  assert.doesNotMatch(JSON.stringify(a), /Private b|Warehouse b|p-b|i-b|99/);
  assert.ok(
    f.calls.some((c) => c[0] === "inventory_item" && c[1].id.length === 1 && c[1].id[0] === "i-a"),
  );
});

test("inventory-only role reads neither offers nor products, and cannot infer from shared SKU", async () => {
  const f = fixture();
  const out = await readInventoryPage(context("a", { inventory_items: "view" }), f.ports, q);
  assert.equal(out.complete, true);
  assert.equal(out.totals.physical, 4);
  assert.equal(out.totals.value, undefined);
  assert.doesNotMatch(JSON.stringify(out), /private item|Private a|p-a|Category a/);
  assert.ok(
    f.calls.every(
      (c) => !["offer", "product", "product_seller", "product_change_action"].includes(c[0]),
    ),
  );
  const denied = await readInventoryPage(context("a", { inventory_items: "view" }), f.ports, {
    ...q,
    q: "Private a",
  });
  assert.equal(denied.matchedRecords, 0);
});

test("price access independent; mismatched relation and foreign offers cannot enrich", async () => {
  const f = fixture({ foreign: true, mismatch: true });
  const out = await readInventoryPage(context(), f.ports, q);
  assert.equal(out.complete, false);
  assert.equal(out.totals.value, 0);
  assert.doesNotMatch(JSON.stringify(out.groups), /Private b|p-b/);
  const price = await readInventoryPage(
    context("a", { inventory_items: "view", offers: "view" }),
    fixture().ports,
    q,
  );
  assert.equal(price.totals.value, 28);
  assert.doesNotMatch(JSON.stringify(price.groups), /Private a|p-a/);
});

test("filters before group pagination across bounded Graph pages; missing completeness explicit", async () => {
  const f = fixture({ extra: 201 });
  const all = await readInventoryPage(context(), f.ports, { ...q, limit: 2 });
  assert.equal(all.complete, true);
  assert.equal(all.matchedRecords, 202);
  assert.equal(all.loadedGroups, 2);
  assert.equal(all.stockCounts.empty, 1);
  const match = await readInventoryPage(context(), f.ports, { ...q, q: "extra-200" });
  assert.equal(match.matchedRecords, 1);
  assert.equal(match.groups[0].rows[0].sku, "extra-200");
  const partial = await readInventoryPage(context(), fixture({ noMetadata: true }).ports, q);
  assert.equal(partial.complete, false);
  assert.equal(partial.partialReason, "source-unavailable");
});

test("missing quantities and no local warehouse remain unknown, not zero", async () => {
  const f = fixture();
  f.sources.inventory_item[0].location_levels = [{ location_id: "w-a", stocked_quantity: 5 }];
  const out = await readInventoryPage(context(), f.ports, q);
  assert.equal(out.complete, false);
  assert.equal(out.stockCounts.unknown, 1);
  assert.equal(out.stockCounts.empty, 0);
  assert.equal(out.groups[0].rows[0].fact.physical, null);
  f.sources.inventory_item[0].location_levels = [
    { location_id: "w-b", stocked_quantity: 90, reserved_quantity: 0 },
  ];
  const missing = await readInventoryPage(context(), f.ports, q);
  assert.equal(missing.stockCounts.unknown, 1);
  assert.equal(missing.totals.missingWarehouse, 1);
  assert.equal(missing.stockCounts.empty, 0);
});

test("Mercur offer item without native variant resolves exact variant and product, never shared SKU", async () => {
  const f = fixture();
  f.sources.inventory_item[0].variants = [];
  f.sources.product_seller = [];
  const result = await readInventoryPage(context(), f.ports, q);
  const row = result.groups[0].rows[0];
  assert.equal(result.complete, true);
  assert.equal(row.fact.productId, "p-a");
  assert.deepEqual(row.name, {
    id: "p-a",
    product: "Private a",
    variant: "M",
    thumbnail: "/private-a.webp",
  });
  assert.equal(result.totals.products, 1);
  assert.equal(result.totals.value, 28);
  assert(f.calls.some((c) => c[0] === "product_variant" && JSON.stringify(c[1].id) === '["v-a"]'));
  assert.doesNotMatch(JSON.stringify(result), /Private b|private-b.webp|p-b/);
  // Product right without offer right sees product identity but never queries price fields.
  const f2 = fixture();
  f2.sources.inventory_item[0].variants = [];
  f2.sources.product_seller = [];
  const productOnly = await readInventoryPage(
    context("a", { inventory_items: "view", products: "view" }),
    f2.ports,
    q,
  );
  assert.equal(productOnly.groups[0].rows[0].name.id, "p-a");
  assert.equal(productOnly.totals.value, undefined);
  assert(!Object.hasOwn(productOnly.groups[0].rows[0].fact, "price"));
  assert(
    f2.calls
      .filter((c) => c[0] === "offer")
      .every((c) => !c[2].some((field) => field.startsWith("prices.") || field === "sku")),
  );
});

test("foreign, duplicate, missing and mismatched exact variants cannot enrich an unlinked item", async () => {
  for (const kind of ["foreign", "duplicate", "missing", "unlinked", "duplicate-offer"]) {
    const f = fixture();
    f.sources.inventory_item[0].variants = [];
    f.sources.product_seller = [];
    if (kind === "foreign") f.sources.product_variant[0].product_id = "p-b";
    if (kind === "duplicate") f.sources.product_variant.push({ ...f.sources.product_variant[0] });
    if (kind === "missing") f.sources.product_variant.shift();
    if (kind === "unlinked") f.sources.offer[0].inventory_item_link.inventory_item_id = "not-owned";
    if (kind === "duplicate-offer") f.sources.offer.push({ ...f.sources.offer[0], id: "dupe" });
    const result = await readInventoryPage(context(), f.ports, q);
    const row = result.groups[0].rows[0];
    assert.equal(result.complete, false, kind);
    assert.equal(row.fact.productId, undefined, kind);
    assert.equal(row.name, undefined, kind);
    assert.equal(row.fact.price, null, kind);
    assert.equal(row.fact.available, 3, kind);
    assert.doesNotMatch(
      JSON.stringify(result),
      /Private a|Private b|private-a.webp|private-b.webp|p-b/,
      kind,
    );
  }
});

test("hostile over-return: duplicate ownership links cannot claim a complete selection", async () => {
  const f = fixture({ extra: 1 });
  f.sources.inventory_item_seller[2] = { seller_id: "a", inventory_item_id: "i-a" };
  const out = await readInventoryPage(context(), f.ports, q);
  assert.equal(out.complete, false);
  assert.equal(out.partialReason, "inconsistent-source");
  assert.equal(out.totals.physical, 4);
  assert.equal(out.matchedRecords, 1);
});

test("hostile over-return: a foreign offer_id rule cannot set an authorized item's price", async () => {
  const f = fixture();
  f.sources.offer[0].prices = [
    {
      id: "foreign-price",
      amount: 987,
      currency_code: "usd",
      price_rules: [{ attribute: "offer_id", value: "o-b" }],
    },
    {
      id: "own-price",
      amount: 7,
      currency_code: "usd",
      price_rules: [{ attribute: "offer_id", value: "o-a" }],
    },
  ];
  const out = await readInventoryPage(context(), f.ports, q);
  assert.equal(out.complete, false);
  assert.equal(out.groups[0].rows[0].fact.price, 7);
  assert.equal(out.totals.value, 28);
  assert.doesNotMatch(JSON.stringify(out), /987|3948/);
  f.sources.offer[0].prices.push({
    id: "second-own-price",
    amount: 8,
    currency_code: "usd",
    price_rules: [{ attribute: "offer_id", value: "o-a" }],
  });
  const ambiguous = await readInventoryPage(context(), f.ports, q);
  assert.equal(ambiguous.complete, false);
  assert.equal(ambiguous.groups[0].rows[0].fact.price, null);
  assert.equal(ambiguous.totals.value, 0);
});

test("hostile over-return: product-only cannot read an offer-specific SKU or price", async () => {
  const f = fixture();
  f.sources.inventory_item[0].sku = undefined;
  f.sources.inventory_item[0].variants[0].sku = undefined;
  f.sources.product[0].variants[0].sku = undefined;
  f.sources.product_variant[0].sku = undefined;
  f.sources.offer[0].sku = "PRIVATE-OFFER-SKU";
  const productOnly = context("a", { inventory_items: "view", products: "view" });
  const out = await readInventoryPage(productOnly, f.ports, q);
  assert.equal(out.complete, true);
  assert.equal(out.groups[0].rows[0].name.id, "p-a");
  assert.equal(out.groups[0].rows[0].sku, "");
  assert(!Object.hasOwn(out.groups[0].rows[0].fact, "price"));
  assert.doesNotMatch(JSON.stringify(out), /PRIVATE-OFFER-SKU/);
  const searched = await readInventoryPage(productOnly, f.ports, {
    ...q,
    q: "sku PRIVATE-OFFER-SKU",
  });
  assert.equal(searched.matchedRecords, 0);
});

test("contradictory duplicate item/catalog/warehouse rows are not selected arbitrarily", async () => {
  const duplicates = fixture();
  duplicates.sources.inventory_item.push({ ...duplicates.sources.inventory_item[0] });
  const out = await readInventoryPage(context(), duplicates.ports, q);
  assert.equal(out.complete, false);
  assert.equal(out.matchedRecords, 0);
  const catalog = fixture();
  catalog.sources.product.push({ ...catalog.sources.product[0], title: "Contradictory Name" });
  const masked = await readInventoryPage(context(), catalog.ports, q);
  assert.equal(masked.complete, false);
  assert.equal(masked.groups[0].rows[0].name, undefined);
  assert.equal(masked.groups[0].rows[0].fact.productId, undefined);
  assert.doesNotMatch(JSON.stringify(masked), /Contradictory Name|Private a/);
  const warehouse = fixture();
  warehouse.sources.stock_location.push({
    ...warehouse.sources.stock_location[0],
    name: "Contradictory Warehouse",
  });
  const neutral = await readInventoryPage(context(), warehouse.ports, q);
  assert.equal(neutral.complete, false);
  assert.equal(neutral.groups[0].rows[0].fact.warehouse, "Almacén");
  assert.doesNotMatch(JSON.stringify(neutral), /Contradictory Warehouse|Warehouse a/);
});

test("Graph monetary decimal text preserves old offer price semantics without coercing empty to zero", async () => {
  const f = fixture();
  f.sources.offer[0].prices[0].amount = "7.00";
  const textPrice = await readInventoryPage(context(), f.ports, q);
  assert.equal(textPrice.complete, true);
  assert.equal(textPrice.groups[0].rows[0].fact.price, 7);
  assert.equal(textPrice.totals.value, 28);
  f.sources.offer[0].prices[0].amount = "";
  const invalid = await readInventoryPage(context(), f.ports, q);
  assert.equal(invalid.complete, false);
  assert.equal(invalid.groups[0].rows[0].fact.price, null);
  assert.equal(invalid.totals.unpriced, 4);
});
