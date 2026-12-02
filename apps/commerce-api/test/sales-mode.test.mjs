import assert from "node:assert/strict";
import { test } from "node:test";
import { assertOfferCanBeCarted, storeWhatsapp } from "../src/lib/sales-mode.ts";

const sellers = {
  sel_shop: { id: "sel_shop", metadata: null },
  sel_wa: { id: "sel_wa", metadata: { agestyles_sales: { mode: "catalog_whatsapp" } } },
};
const offers = { offer_shop: "sel_shop", offer_wa: "sel_wa", offer_ghost: "sel_gone" };

const scope = {
  resolve: () => ({
    graph: async ({ entity, filters }) => {
      if (entity === "offer") {
        const seller_id = offers[filters.id];
        return { data: seller_id ? [{ id: filters.id, seller_id }] : [] };
      }
      const seller = sellers[filters.id];
      return { data: seller ? [seller] : [] };
    },
  }),
};

test("a normal store's offer can be added to the cart", async () => {
  await assertOfferCanBeCarted(scope, "offer_shop");
});

test("an offer of a catalog-only store is rejected with a Spanish message", async () => {
  await assert.rejects(
    () => assertOfferCanBeCarted(scope, "offer_wa"),
    (error) => error.type === "not_allowed" && /WhatsApp/.test(error.message),
  );
});

test("unknown or missing offers are left for the cart to judge", async () => {
  await assertOfferCanBeCarted(scope, "offer_unknown");
  await assertOfferCanBeCarted(scope, undefined);
  await assertOfferCanBeCarted(scope, 42);
});

test("the store's WhatsApp comes from its information or the legacy number", () => {
  assert.equal(
    storeWhatsapp({ id: "a", metadata: { agestyles_info: { whatsapp: " +5351 " } } }),
    "+5351",
  );
  assert.equal(storeWhatsapp({ id: "a", metadata: { whatsapp_phone: "+5352" } }), "+5352");
  assert.equal(storeWhatsapp({ id: "a", metadata: null }), null);
});
