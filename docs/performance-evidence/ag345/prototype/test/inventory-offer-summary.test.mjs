import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { readInventoryOfferSummary, validateInventorySummaryIds } =
  await import("../src/lib/inventory-offer-summary.ts");
const { ownedInventoryBasePrice } = await import("../src/lib/inventory-offer-price.ts");
const context = {
  actorType: "member",
  actorId: "member-a",
  sellerId: "seller-a",
  sellerMemberId: "membership-a",
  permissionsEnforced: true,
  permissions: { inventory_items: "view", offers: "view", products: "view" },
};
const item = (n) => "iitem_" + String(n).padStart(5, "0");
function fixture(
  n = 4,
  {
    foreign = false,
    ignoreNested = false,
    missingMetadata = false,
    duplicateLink = false,
    malformedRule = false,
  } = {},
) {
  const calls = [];
  const ownIds = Array.from({ length: n }, (_, i) => item(i));
  const links = ownIds.map((inventory_item_id) => ({ seller_id: "seller-a", inventory_item_id }));
  if (duplicateLink) links.push({ ...links[0] });
  const offers = ownIds.slice(1).map((inventory_item_id, i) => ({
    id: "offer-" + i,
    seller_id: "seller-a",
    product_id: "prod-" + i,
    variant_id: "variant-" + i,
    sku: "sku-" + i,
    inventory_item_link: { inventory_item_id, required_quantity: 1 },
    prices: [
      {
        id: "p" + i,
        amount: "7.00",
        currency_code: "usd",
        price_rules: [{ attribute: "offer_id", value: "offer-" + i }],
      },
      { id: "tier-" + i, amount: 5, currency_code: "usd", min_quantity: 3 },
    ],
  }));
  if (malformedRule)
    offers[0].prices.unshift({
      id: "foreign-price",
      amount: 999,
      currency_code: "usd",
      price_rules: [{ attribute: "offer_id", value: "offer-other" }],
    });
  const foreignOffer = {
    id: "offer-other",
    seller_id: "seller-b",
    product_id: "private-other",
    variant_id: "private-other-v",
    sku: "private-other-sku",
    inventory_item_link: { inventory_item_id: item(1), required_quantity: 1 },
    prices: [{ amount: 999, currency_code: "usd" }],
  };
  return {
    calls,
    ownIds,
    links,
    offers,
    ports: {
      async listSellerMembers(filters) {
        calls.push(["membership", filters]);
        return filters.seller_id === "seller-a" &&
          filters.member_id === "member-a" &&
          filters.id === "membership-a"
          ? [{ id: "membership-a", seller_id: "seller-a", member_id: "member-a" }]
          : [];
      },
      async graph(input) {
        calls.push([input.entity, input.filters, input.fields, input.pagination]);
        assert.equal(input.filters.seller_id, "seller-a");
        let rows;
        if (input.entity === "inventory_item_seller")
          rows = links.filter((r) => input.filters.inventory_item_id.includes(r.inventory_item_id));
        else if (input.entity === "offer") {
          const ids = input.filters.inventory_item_link.inventory_item_id;
          rows = ignoreNested
            ? [...offers]
            : offers.filter((r) => ids.includes(r.inventory_item_link.inventory_item_id));
          if (foreign) rows.push(foreignOffer);
        } else throw Error("Unrequested entity: " + input.entity);
        const { take, skip } = input.pagination;
        return {
          data: rows.slice(skip, skip + take),
          ...(missingMetadata && input.entity === "offer"
            ? {}
            : { metadata: { count: rows.length, skip } }),
        };
      },
    },
  };
}
test("scope, membership and bounded exact IDs are required before graph", async () => {
  for (const input of [
    ["foreign;DROP"],
    [item(0), item(0)],
    Array.from({ length: 2001 }, (_, i) => item(i)),
    null,
  ])
    assert.throws(() => validateInventorySummaryIds(input));
  for (const ctx of [
    { ...context, permissions: { inventory_items: "view" } },
    { ...context, actorId: "member-b" },
    { ...context, permissionsEnforced: false },
    { ...context, actorType: "user" },
  ]) {
    const f = fixture();
    await assert.rejects(readInventoryOfferSummary(ctx, f.ports, f.ownIds));
    assert(!f.calls.some((c) => c[0] === "offer"));
  }
  const f = fixture();
  await assert.rejects(readInventoryOfferSummary(context, f.ports, [item(999)]), {
    code: "forbidden",
  });
  const empty = await readInventoryOfferSummary(context, f.ports, []);
  assert.deepEqual(empty, { complete: true, items: [] });
});
test("scoped exact link reads only offers and authorized items; no sales/stock or tier", async () => {
  const f = fixture(4);
  const out = await readInventoryOfferSummary(context, f.ports, [item(0), item(1)]);
  assert.equal(out.complete, true);
  assert.deepEqual(out.items[0], { inventoryItemId: item(0), state: "no-offer", price: null });
  assert.deepEqual(out.items[1], {
    inventoryItemId: item(1),
    state: "offer",
    sku: "sku-0",
    price: 7,
    currencyCode: "usd",
    productId: "prod-0",
    variantId: "variant-0",
  });
  assert(f.calls.every((c) => ["membership", "inventory_item_seller", "offer"].includes(c[0])));
  assert.equal(
    f.calls.find((c) => c[0] === "offer")[1].inventory_item_link.inventory_item_id.length,
    2,
  );
  assert(
    f.calls
      .find((c) => c[0] === "offer")[2]
      .every((field) => !field.includes("location_levels") && !field.includes("sale")),
  );
  const masked = await readInventoryOfferSummary(
    { ...context, permissions: { inventory_items: "view", offers: "view" } },
    f.ports,
    [item(1)],
  );
  assert.equal(masked.items[0].price, 7);
  assert(!Object.hasOwn(masked.items[0], "productId"));
  assert(!Object.hasOwn(masked.items[0], "variantId"));
});
test("nested filter over-return/foreign/missing metadata => unknown not no-offer", async () => {
  for (const opts of [{ foreign: true }, { ignoreNested: true }, { missingMetadata: true }]) {
    const f = fixture(5, opts);
    const out = await readInventoryOfferSummary(context, f.ports, [item(0), item(1)]);
    assert.equal(out.complete, false);
    assert(out.items.every((row) => row.state === "unknown" && row.price === null));
    assert.doesNotMatch(JSON.stringify(out), /private-other|999|sku-0/);
  }
  const links = fixture(4, { duplicateLink: true });
  const out = await readInventoryOfferSummary(context, links.ports, [item(0), item(1)]);
  assert.equal(out.complete, false);
  assert(out.items.every((r) => r.state === "unknown"));
  assert(!links.calls.some((c) => c[0] === "offer"));
});
test("ambiguous multiple offers/item, duplicated offer across batches and foreign rule fail safely", async () => {
  const f = fixture(104);
  f.offers[100].id = f.offers[0].id;
  const all = await readInventoryOfferSummary(context, f.ports, f.ownIds);
  assert.equal(all.complete, false);
  assert.equal(all.items.find((r) => r.inventoryItemId === item(1)).state, "unknown");
  assert.equal(all.items.find((r) => r.inventoryItemId === item(101)).state, "unknown");
  const d = fixture(4);
  d.offers.push({ ...d.offers[0], id: "dupe-offer" });
  const dup = await readInventoryOfferSummary(context, d.ports, d.ownIds);
  assert.equal(dup.complete, false);
  assert.equal(dup.items.find((r) => r.inventoryItemId === item(1)).state, "unknown");
  const rule = fixture(3, { malformedRule: true });
  const priced = await readInventoryOfferSummary(context, rule.ports, rule.ownIds);
  assert.equal(priced.complete, false);
  assert.equal(priced.items.find((r) => r.inventoryItemId === item(1)).price, 7);
});
test("2000 item cap, deterministic caller order, bound reads ≤101 rows/batch", async () => {
  const f = fixture(2000);
  const requested = [...f.ownIds].reverse();
  const out = await readInventoryOfferSummary(context, f.ports, requested);
  assert.equal(out.complete, true);
  assert.equal(out.items.length, 2000);
  assert.deepEqual(
    out.items.map((r) => r.inventoryItemId),
    requested,
  );
  const reads = f.calls.filter((c) => c[0] !== "membership");
  assert.equal(reads.length, 40);
  assert(reads.every((c) => c[3].take <= 101));
});
test("shared base USD guard: null/no price vs missing, decimal, duplicate and explicit foreign rule", () => {
  assert.deepEqual(ownedInventoryBasePrice("o", []), {
    price: null,
    currencyCode: "",
    inconsistent: false,
  });
  assert.equal(ownedInventoryBasePrice("o", undefined).inconsistent, true);
  const own = {
    id: "p",
    amount: "40.00",
    currency_code: "usd",
    price_rules: [{ attribute: "offer_id", value: "o" }],
  };
  assert.equal(
    ownedInventoryBasePrice("o", [own, { amount: 36, currency_code: "usd", min_quantity: 3 }])
      .price,
    40,
  );
  assert.deepEqual(
    ownedInventoryBasePrice("o", [
      { ...own, amount: 999, price_rules: [{ attribute: "offer_id", value: "foreign" }] },
      own,
    ]),
    { price: 40, currencyCode: "usd", inconsistent: true },
  );
  assert.deepEqual(ownedInventoryBasePrice("o", [own, { ...own, id: "second" }]), {
    price: null,
    currencyCode: "",
    inconsistent: true,
  });
  assert.equal(ownedInventoryBasePrice("o", [{ ...own, amount: "" }]).price, null);
});
