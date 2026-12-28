import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHomeDelivery } from "../src/lib/home-delivery-rules.ts";
import { hasSalesContact, requireSalesContact } from "../src/lib/store-info.ts";

test("with fixed prices, taking orders home needs a price", () => {
  assert.deepEqual(parseHomeDelivery({ offered: true, price: 2.5 }, true), {
    offered: true,
    price: 2.5,
  });
  assert.equal(parseHomeDelivery({ offered: true, price: 0 }, true).price, 0);
  for (const price of [undefined, null, "3", -1, Number.NaN, 1.005, 1001])
    assert.throws(() => parseHomeDelivery({ offered: true, price }, true));
  assert.throws(() => parseHomeDelivery({ price: 3 }, true), /Indica si llevas/);
  assert.deepEqual(parseHomeDelivery({ offered: false }, true), { offered: false, price: null });
  // By municipality or distance the price comes from the tariff.
  assert.deepEqual(parseHomeDelivery({ offered: true, price: 9 }, false), {
    offered: true,
    price: null,
  });
});

test("a store needs a WhatsApp or a phone to sell; an email is not enough", async () => {
  assert.equal(hasSalesContact({ whatsapp: null, phones: [] }), false);
  assert.equal(hasSalesContact({ whatsapp: null, phones: ["+5352497039"] }), true);
  const scope = (metadata) => ({
    resolve: () => ({ graph: async () => ({ data: [{ id: "sel_1", metadata }] }) }),
  });
  await assert.rejects(
    requireSalesContact(scope({ agestyles_info: { email: "a@b.co" } }), "sel_1"),
    /WhatsApp o un teléfono/,
  );
  // The number of the stores from before the information page also counts.
  await requireSalesContact(scope({ whatsapp_phone: "+5352497039" }), "sel_1");
});
