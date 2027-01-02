import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const { parseHomeDelivery, parsePickup } = await import("../src/lib/home-delivery-rules.ts");
const { offeredBy } = await import("../src/lib/store-fulfillment.ts");
const { hasPickupPlace, hasSalesContact, readPublicInfo, requireSalesContact } =
  await import("../src/lib/store-info.ts");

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

const option = (code, shown = true) => ({
  name: code === "pickup" ? "Recogida en tienda" : "Entrega a domicilio",
  type: { code },
  rules: [
    { attribute: "is_return", value: "false" },
    { attribute: "enabled_in_store", value: String(shown) },
  ],
});

test("the checkout's options say how a store delivers; a hidden one does not count", () => {
  assert.equal(offeredBy([]), null);
  assert.deepEqual(offeredBy([option("pickup"), option("delivery", false)]), {
    pickup: true,
    delivery: false,
  });
  assert.deepEqual(offeredBy([option("pickup", false), option("delivery")]), {
    pickup: false,
    delivery: true,
  });
  // Without the rule Medusa shows it, and an old option may only have its name.
  assert.deepEqual(offeredBy([{ name: "Recogida en tienda" }]), { pickup: true, delivery: false });
  // Returns are not a way to receive an order.
  const back = { ...option("pickup"), rules: [{ attribute: "is_return", value: "true" }] };
  assert.equal(offeredBy([back]), null);
});

test("a store whose information contradicts its checkout is shown as the checkout", async () => {
  const seller = {
    id: "sel_1",
    status: "open",
    metadata: {
      agestyles_info: { fulfillment: { pickup: false, delivery: true, delivery_note: "Hoy" } },
    },
  };
  const scope = {
    resolve: () => ({
      graph: async ({ entity }) => ({
        data:
          entity === "seller"
            ? [seller]
            : [
                { shipping_option: option("pickup") },
                { shipping_option: option("delivery", false) },
              ],
      }),
    }),
  };
  assert.deepEqual((await readPublicInfo(scope, { sellerId: "sel_1" })).info.fulfillment, {
    pickup: true,
    delivery: false,
    delivery_note: "Hoy",
  });
});

test("pickup needs to say where, or to keep the place private", () => {
  const place = { area: "Playa", reference: " Al lado   del DHL " };
  assert.equal(parsePickup({ offered: false }, false), null, "apps from before");
  assert.equal(parsePickup({ pickup: true, ...place }, false).reference, "Al lado del DHL");
  assert.throws(() => parsePickup({ pickup: true, area: "Playa" }, true), /municipio/);
  assert.throws(() => parsePickup({ pickup: true, reference: "x" }, true), /municipio/);
  assert.equal(parsePickup({ pickup: true, location_public: false }, false).pickup, true);
  assert.equal(parsePickup({ pickup: false }, true).pickup, false);
  assert.throws(() => parsePickup({ pickup: false }, false), /al menos una/);
  assert.throws(() => parsePickup({ pickup: "true" }, true), /Indica/);
  assert.equal(hasPickupPlace({ location_public: true, address: {} }), false);
  assert.equal(hasPickupPlace({ location_public: false, address: {} }), true);
});

test("an approximate pickup needs a separate public landmark, WhatsApp clears it", () => {
  const data = { pickup: true, pickup_mode: "approximate", area: "Vedado", reference: "Puerta 33" };
  assert.throws(() => parsePickup(data, true), /referencia pública/);
  assert.throws(
    () => parsePickup({ ...data, pickup_reference: "a".repeat(161) }, true),
    /referencia pública/,
  );
  const input = { ...data, pickup_reference: "  Parque  central " };
  const saved = parsePickup(input, true);
  assert.equal(saved.location_public, false);
  assert.equal(saved.pickup_reference, "Parque central");
  assert.equal(parsePickup({ ...input, pickup_mode: "whatsapp" }, true).pickup_reference, null);
  assert.throws(() => parsePickup({ ...input, area: " " }, true), /municipio/);
  assert.throws(() => parsePickup({ ...input, pickup_mode: "other" }, true), /ubicación/);
});

test("delivery without pickup only accepts an explicitly private origin and a public zone", () => {
  const origin = {
    pickup: false,
    private_origin: true,
    location_public: false,
    pickup_mode: "whatsapp",
    area: "Vedado · Plaza de la Revolución",
  };
  assert.equal(parsePickup(origin, true).privateOrigin, true);
  assert.equal(parsePickup({ pickup: false }, true).privateOrigin, undefined);
  assert.throws(() => parsePickup({ ...origin, area: "" }, true), /zona/);
  assert.throws(() => parsePickup({ ...origin, location_public: true }, true), /privado/);
  assert.throws(() => parsePickup({ ...origin, pickup_mode: "exact" }, true), /privado/);
});
