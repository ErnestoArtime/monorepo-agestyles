import { performance } from "node:perf_hooks";
import "../test/fixtures/relative-ts.mjs";
const { readInventoryOfferSummary } = await import("../src/lib/inventory-offer-summary.ts");
const { summarizeOffers, unpricedDraftStock } = await import("../src/lib/product-sale-rules.ts");
const ctx = {
  actorType: "member",
  actorId: "member-a",
  sellerId: "seller-a",
  sellerMemberId: "membership-a",
  permissionsEnforced: true,
  permissions: { inventory_items: "view", offers: "view", products: "view" },
};
const n = Number(process.argv[2] ?? 300);
if (![300, 1000, 10000].includes(n)) throw Error("Use 300, 1000 or 10000 products");
const items = [],
  offers = [],
  variants = [],
  owned = new Set(),
  locations = new Set(["loc-a", "loc-b"]),
  byItem = new Map();
for (let p = 0; p < n; p++)
  for (let v = 0; v < 6; v++) {
    const j = p * 6 + v,
      id = "iitem_" + String(j).padStart(7, "0"),
      product_id = "prod_" + p,
      variant_id = "variant_" + j,
      sku = "sku-" + j;
    const location_levels = [
      { location_id: "loc-a", stocked_quantity: 4, reserved_quantity: 1 },
      { location_id: "loc-b", stocked_quantity: 2, reserved_quantity: 0 },
    ];
    const link = {
      inventory_item_id: id,
      required_quantity: 1,
      inventory_item: { location_levels },
    };
    items.push(id);
    owned.add(id);
    if (p % 10 === 0) {
      variants.push({
        id: variant_id,
        product_id,
        sku,
        product: { status: "draft" },
        inventory_items: [{ inventory_item_id: id, inventory: { location_levels } }],
      });
      continue;
    }
    const row = {
      id: "offer-" + j,
      seller_id: "seller-a",
      product_id,
      variant_id,
      sku,
      inventory_item_link: link,
      prices: [
        {
          id: "price-" + j,
          amount: 7,
          currency_code: "usd",
          price_rules: [{ attribute: "offer_id", value: "offer-" + j }],
        },
        { id: "tier-" + j, amount: 5, currency_code: "usd", min_quantity: 3 },
      ],
    };
    offers.push(row);
    byItem.set(id, {
      ...row,
      inventory_item_link: { inventory_item_id: id, required_quantity: 1 },
    });
  }
const requested = items.slice(0, 2000);
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
const sample = [];
for (let i = 0; i < 5; i++) {
  let t = performance.now();
  const base = summarizeOffers(offers, locations);
  const legacy = {
    offers: base.concat(
      unpricedDraftStock(variants, new Set(base.map((r) => r.variant_id)), owned, locations),
    ),
    sales: [],
  };
  const oldMs = performance.now() - t;
  let graphCalls = 0,
    graphRows = 0,
    graphBytes = 0;
  const ports = {
    async listSellerMembers() {
      return [{ id: "membership-a", seller_id: "seller-a", member_id: "member-a" }];
    },
    async graph(input) {
      const ids =
        input.entity === "offer"
          ? input.filters.inventory_item_link.inventory_item_id
          : input.filters.inventory_item_id;
      const rows =
        input.entity === "offer"
          ? ids.flatMap((id) => (byItem.has(id) ? [byItem.get(id)] : []))
          : ids
              .filter((id) => owned.has(id))
              .map((inventory_item_id) => ({ seller_id: "seller-a", inventory_item_id }));
      graphCalls++;
      graphRows += rows.length;
      graphBytes += bytes(rows);
      return { data: rows, metadata: { count: rows.length, skip: 0 } };
    },
  };
  t = performance.now();
  const narrow = await readInventoryOfferSummary(ctx, ports, requested);
  const newMs = performance.now() - t;
  if (!narrow.complete) throw Error("Incomplete fixture");
  const legacyBySku = new Map(legacy.offers.map((row) => [row.sku, row]));
  let matched = 0,
    unpricedDraft = 0;
  for (const row of narrow.items) {
    if (row.state === "no-offer") {
      unpricedDraft++;
      continue;
    }
    if (row.state !== "offer" || legacyBySku.get(row.sku)?.price !== row.price)
      throw Error("Price mismatch");
    matched++;
  }
  const compact = {
    complete: narrow.complete,
    currencyCode: "usd",
    offersByItem: Object.fromEntries(
      narrow.items.flatMap(({ inventoryItemId, state, ...rest }) =>
        state === "offer"
          ? [
              [
                inventoryItemId,
                {
                  sku: rest.sku,
                  price: rest.price,
                  productId: rest.productId,
                  variantId: rest.variantId,
                },
              ],
            ]
          : [],
      ),
    ),
    noOfferIds: narrow.items
      .filter((row) => row.state === "no-offer")
      .map((row) => row.inventoryItemId),
    unknownIds: narrow.items
      .filter((row) => row.state === "unknown")
      .map((row) => row.inventoryItemId),
  };
  const requestBodyBytes = bytes({ inventoryItemIds: requested });
  sample.push({
    oldMs,
    newMs,
    legacyBytes: bytes(legacy),
    narrowBytes: bytes(narrow),
    legacyRows: legacy.offers.length,
    narrowRows: narrow.items.length,
    requestBodyBytes,
    narrowTotalBytes: bytes(narrow) + requestBodyBytes,
    compactResponseBytes: bytes(compact),
    compactTotalBytes: bytes(compact) + requestBodyBytes,
    graphCalls,
    graphRows,
    graphBytes,
    matchedPrices: matched,
    missingDraftIdentity: unpricedDraft,
    rssMiB: process.memoryUsage().rss / 1048576,
  });
}
console.log(
  JSON.stringify(
    {
      n,
      variants: n * 6,
      requested: requested.length,
      note: "Synthetic indexed Graph; old pure summaries omit real Graph/discount costs, no HTTP/SQL/UI timings, draft identity and stock not equivalent; legacy sales empty",
      samples: sample,
    },
    null,
    2,
  ),
);
