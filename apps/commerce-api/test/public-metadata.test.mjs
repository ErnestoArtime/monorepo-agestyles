import assert from "node:assert/strict";
import test from "node:test";
import { publicMetadataOnly, withoutPrivateMetadata } from "../src/lib/public-metadata.ts";

const seller = {
  id: "sel_1",
  metadata: { whatsapp_phone: "+535", agestyles_plan: { payments: [{ reference: "TRF-1" }] } },
};

test("a store's plan and payments never leave by a public answer, wherever it hangs", () => {
  const answer = {
    sellers: [seller],
    product: {
      seller,
      metadata: { catalog_specifications: { Talla: "M" }, agestyles_withdrawn: { reason: "x" } },
      variants: [{ metadata: { own: 1 }, offers: [{ seller }] }],
    },
  };
  const clean = withoutPrivateMetadata(answer);
  assert.doesNotMatch(JSON.stringify(clean), /TRF-1|agestyles_plan|withdrawn/);
  assert.deepEqual(clean.sellers[0].metadata, { whatsapp_phone: "+535" });
  assert.deepEqual(clean.product.metadata, { catalog_specifications: { Talla: "M" } });
  assert.deepEqual(clean.product.variants[0].metadata, { own: 1 });
  assert.equal(seller.metadata.agestyles_plan.payments.length, 1);
});

test("it covers the list of stores and any answer asked with metadata", () => {
  const ask = (originalUrl, query = {}) => {
    let sent;
    const res = { json: (body) => (sent = body) };
    publicMetadataOnly({ originalUrl, query }, res, () => {});
    res.json({ seller });
    return JSON.stringify(sent).includes("TRF-1");
  };
  assert.equal(ask("/store/sellers?limit=3"), false);
  assert.equal(ask("/store/orders/o", { fields: "+seller.metadata" }), false);
  assert.equal(ask("/store/products", { fields: "*seller" }), false);
});
