import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Modules } from "@medusajs/framework/utils";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.endsWith("/product-sale-rules") ||
      specifier.endsWith("/product-publication") ||
      specifier.endsWith("/catalog-restock") ||
      specifier.endsWith("/catalog-restock-rules") ||
      specifier.endsWith("/product-lifecycle-rules") ||
      specifier.endsWith("/storefront-catalog") ||
      specifier.endsWith("/catalog-search-rules") ||
      specifier.endsWith("/sale-title") ||
      specifier.endsWith("/store-info") ||
      specifier.endsWith("/store-fulfillment") ||
      specifier.endsWith("/home-delivery-rules") ||
      specifier.endsWith("/record-inventory-movement")
    )
      return next(specifier + ".ts", context);
    // Creating a store's warehouse needs the whole of Medusa; these stores already have one.
    if (specifier.endsWith("/store-warehouse"))
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const ensureStoreWarehouse=async()=>({id:"own",name:"Almacén"})',
      };
    return next(specifier, context);
  },
});
const { readSale, applySale, requireContactToOffer } = await import("../src/lib/product-sale.ts");
hooks.deregister();

function fixture() {
  const levels = [
    { location_id: "own", stocked_quantity: 5, reserved_quantity: 2 },
    { location_id: "other", stocked_quantity: 90, reserved_quantity: 0 },
    { location_id: "over", stocked_quantity: 1, reserved_quantity: 2 },
  ];
  const data = {
    product_variant: [
      {
        id: "v",
        inventory_items: [{ inventory_item_id: "i", inventory: { location_levels: levels } }],
      },
      { id: "new" },
    ],
    shipping_option_seller: [],
    inventory_item_seller: [{ inventory_item_id: "i" }],
    stock_location_seller: [{ stock_location_id: "own" }, { stock_location_id: "over" }],
    offer: [
      {
        id: "o",
        variant_id: "v",
        prices: [{ amount: 10, currency_code: "usd" }],
        inventory_item_link: [
          { inventory_item_id: "i", inventory_item: { location_levels: levels } },
        ],
      },
    ],
  };
  const scope = {
    resolve: (key) =>
      key === Modules.LOCKING
        ? { execute: (_, fn) => fn() }
        : { graph: ({ entity }) => ({ data: data[entity] }) },
  };
  return { scope, data };
}

test("sheet counts only the store's sellable units before and after creating an offer", async () => {
  const { scope, data } = fixture();
  for (const price of [10, null]) {
    const rows = await readSale(scope, "shop", "p");
    assert.deepEqual(
      rows.map(({ variant_id, price, available }) => ({ variant_id, price, available })),
      [
        { variant_id: "v", price, available: 3 },
        { variant_id: "new", price: null, available: null },
      ],
    );
    // Without inventory there is nothing to count yet: its first stock goes with the price.
    assert.equal(rows[1].stock_at, null);
    data.offer = [];
  }
});

test("the sheet says where to record its stock only when there is one warehouse", async () => {
  const { scope, data } = fixture();
  const [first] = data.stock_location_seller;
  data.stock_location_seller = [first];
  const [one] = await readSale(scope, "shop", "p");
  assert.equal(one.stock_at.location_id, first.stock_location_id);
  assert.ok(one.stock_at.inventory_item_id);
  data.stock_location_seller = [first, { ...first, stock_location_id: "other" }];
  const [several] = await readSale(scope, "shop", "p");
  assert.equal(several.stock_at, null);
});

test("stale edits cannot silently lose initial stock or a removed variant", async () => {
  const { scope } = fixture();
  for (const variant_id of ["v", "removed"]) {
    await assert.rejects(
      applySale(scope, { sellerId: "shop", memberId: "me" }, { id: "p", title: "P" }, [
        { variant_id, price: 10, stock: 4 },
      ]),
      /actualiza/i,
    );
  }
});

test("only a new offer or publishing needs the store's contact", async () => {
  const { scope, data } = fixture();
  data.seller = [{ id: "shop", metadata: {} }];
  const check = (rows, publish = false) => requireContactToOffer(scope, "shop", "p", rows, publish);
  await check([]);
  await check([{ variant_id: "v", price: 12 }]);
  await assert.rejects(check([{ variant_id: "new", price: 12 }]), /WhatsApp o un teléfono/);
  await assert.rejects(check([], true), /WhatsApp o un teléfono/);
  data.seller = [{ id: "shop", metadata: { whatsapp_phone: "+5351234567" } }];
  await check([{ variant_id: "new", price: 12 }], true);
});
