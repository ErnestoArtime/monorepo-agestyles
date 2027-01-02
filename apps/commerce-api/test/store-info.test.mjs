import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const {
  fullStoreInfo,
  isSellerId,
  parseInfoBody,
  readPublicInfo,
  readSellerInfo,
  storedStoreInfo,
  validatePickupMode,
} = await import("../src/lib/store-info.ts");

const info = {
  fulfillment: { pickup: true, delivery: false, delivery_note: null },
  phones: ["+5352497039"],
  address: { line: "Calle 26 #102A", area: "Miramar", city: "La Habana", reference: null },
};

/** A container whose query returns the given sellers, filtered like Medusa's graph would. */
const scopeWith = (sellers) => ({
  resolve: () => ({
    graph: async ({ filters }) => ({
      data: sellers.filter((seller) =>
        Object.entries(filters).every(([key, value]) => seller[key] === value),
      ),
    }),
  }),
});
const seller = (extra) => ({
  id: "sel_ABC",
  handle: "dulceria",
  status: "open",
  metadata: { agestyles_info: info, other: "kept" },
  ...extra,
});

test("a buyer sees the information of an open store, by id or by handle", async () => {
  const scope = scopeWith([seller()]);
  const byId = await readPublicInfo(scope, { sellerId: "sel_ABC" });
  assert.equal(byId?.seller_id, "sel_ABC");
  assert.deepEqual(byId?.info.phones, ["+5352497039"]);
  assert.equal(byId?.info.fulfillment.pickup, true);
  assert.equal((await readPublicInfo(scope, { handle: "dulceria" }))?.seller_id, "sel_ABC");
});

test("a buyer sees nothing for a pending or suspended store, an unknown one or an empty one", async () => {
  for (const status of ["pending_approval", "suspended", "terminated"]) {
    const scope = scopeWith([seller({ status })]);
    assert.equal(await readPublicInfo(scope, { sellerId: "sel_ABC" }), null, status);
  }
  assert.equal(await readPublicInfo(scopeWith([]), { handle: "nadie" }), null);
  const empty = scopeWith([seller({ metadata: {} })]);
  assert.equal(await readPublicInfo(empty, { sellerId: "sel_ABC" }), null);
  const broken = scopeWith([seller({ metadata: { agestyles_info: "basura" } })]);
  assert.equal(await readPublicInfo(broken, { sellerId: "sel_ABC" }), null);
});

test("the team always reads its own information, empty when nothing is stored", async () => {
  const stored = await readSellerInfo(scopeWith([seller()]), "sel_ABC");
  assert.equal(stored.address.area, "Miramar");
  const blank = await readSellerInfo(scopeWith([seller({ metadata: null })]), "sel_ABC");
  assert.deepEqual(blank.phones, []);
  await assert.rejects(readSellerInfo(scopeWith([]), "sel_NOPE"), /Store not found/);
});

test("an editor's body is validated with a Spanish message and a 400", async () => {
  const parsed = await parseInfoBody({
    phones: ["+53 5249 7039"],
    socials: { instagram: "@tienda" },
  });
  assert.deepEqual(parsed.phones, ["+5352497039"]);
  assert.equal(parsed.socials.instagram, "https://instagram.com/tienda");
  await assert.rejects(parseInfoBody({ email: "no-es-correo" }), (error) => {
    assert.match(error.message, /correo/);
    assert.equal(error.type, "invalid_data");
    return true;
  });
  await assert.rejects(parseInfoBody(null), /Faltan los datos/);
});

test("only well-formed seller ids are accepted", () => {
  assert.equal(isSellerId("sel_01ABC"), true);
  for (const value of ["", "sel_", "seller_1", "sel_1; drop", null, undefined, 42]) {
    assert.equal(isSellerId(value), false);
  }
});

test("the WhatsApp already used by the order links pre-fills the information", async () => {
  const legacy = scopeWith([seller({ metadata: { whatsapp_phone: "5352497039" } })]);
  assert.equal((await readSellerInfo(legacy, "sel_ABC")).whatsapp, "5352497039");
  const publicInfo = await readPublicInfo(legacy, { sellerId: "sel_ABC" });
  assert.equal(publicInfo?.info.whatsapp, "5352497039");
  // What the store typed in the information wins over the old value.
  const both = scopeWith([
    seller({ metadata: { whatsapp_phone: "111", agestyles_info: { whatsapp: "+34600111222" } } }),
  ]);
  assert.equal((await readSellerInfo(both, "sel_ABC")).whatsapp, "+34600111222");
});

test("a private place never reaches the public metadata, and its team still reads it", async () => {
  process.env.JWT_SECRET = "secreto-de-prueba";
  const own = await parseInfoBody({
    ...info,
    address: { ...info.address, reference: "Al lado del DHL" },
    location: { lat: 23.144444, lng: -82.386549 },
    location_public: false,
  });
  const stored = storedStoreInfo("sel_ABC", own);
  // Three letters like DHL can occur by chance in the encoded private field.
  assert.doesNotMatch(JSON.stringify(stored), /Calle 26|Al lado del DHL|23\.14|82\.38/);
  assert.equal(stored.address.reference, null);
  assert.equal(stored.address.area, "Miramar");
  assert.deepEqual(await fullStoreInfo("sel_ABC", stored), own);

  const scope = scopeWith([seller({ metadata: { agestyles_info: stored } })]);
  const seen = (await readPublicInfo(scope, { sellerId: "sel_ABC" }))?.info;
  assert.equal(seen?.location, null);
  assert.equal(seen?.address.line, null);
  assert.equal("private_place" in seen, false);
  assert.equal((await readSellerInfo(scope, "sel_ABC")).address.line, "Calle 26 #102A");

  // Copied to another store, or with another secret, it opens nothing.
  assert.equal((await fullStoreInfo("sel_OTRA", stored)).location, null);
  process.env.JWT_SECRET = "otro";
  assert.equal((await fullStoreInfo("sel_ABC", stored)).location, null);
});

test("a store that shows its place keeps it readable, as before", async () => {
  const own = await parseInfoBody({ ...info, location: { lat: 23.1, lng: -82.3 } });
  assert.equal(own.location_public, true);
  assert.equal(storedStoreInfo("sel_ABC", own), own);
});

test("pickup modes isolate private directions from the public landmark", async () => {
  process.env.JWT_SECRET = "secreto-de-prueba";
  const own = await parseInfoBody({
    ...info,
    location_public: false,
    pickup_reference: " Frente al parque ",
    address: { ...info.address, reference: "Puerta 33" },
    location: { lat: 23.144444, lng: -82.386549 },
  });
  validatePickupMode(own, "approximate");
  const stored = storedStoreInfo("sel_ABC", own);
  const scope = scopeWith([seller({ metadata: { agestyles_info: stored } })]);
  const seen = (await readPublicInfo(scope, { sellerId: "sel_ABC" })).info;
  assert.equal(seen.address.reference, "Frente al parque");
  assert.equal(seen.location, null);
  assert.doesNotMatch(JSON.stringify([seen, stored]), /Calle 26|Puerta 33|23\.144|82\.386/);
  assert.deepEqual(await fullStoreInfo("sel_ABC", stored), own);
  const hidden = { ...own, pickup_reference: null, whatsapp: null };
  assert.throws(() => validatePickupMode(hidden, "whatsapp"), /WhatsApp/);
  const contact = { ...hidden, whatsapp: "+5352497039" };
  validatePickupMode(contact, "whatsapp");
  const privateScope = scopeWith([
    seller({ metadata: { agestyles_info: storedStoreInfo("sel_ABC", contact) } }),
  ]);
  const visible = (await readPublicInfo(privateScope, { sellerId: "sel_ABC" })).info;
  assert.equal(visible.address.reference, null);
  assert.equal(visible.location, null);
  assert.equal(visible.address.area, "Miramar");
  const exact = { ...hidden, location_public: true };
  validatePickupMode(exact, "exact");
  assert.throws(() => validatePickupMode({ ...exact, location: null }, "exact"), /mapa/);
  assert.throws(() => validatePickupMode(own, "exact"), /modalidad/);
});

test("delivery-only store quotes a private route but publishes only its zone and landmark", async (t) => {
  const { quoteFromLocation } = await import("../src/lib/delivery-quote.ts");
  process.env.JWT_SECRET = "prueba-origen-envios";
  const origin = { lat: 23.136359, lng: -82.38797 };
  const privateInfo = await parseInfoBody({
    ...info,
    address: { ...info.address, area: "Vedado · Plaza de la Revolución" },
    fulfillment: { delivery: true, pickup: false },
    location_public: false,
    location: origin,
    pickup_reference: "Cerca del parque",
  });
  const stored = storedStoreInfo("sel_ABC", privateInfo);
  const scope = scopeWith([seller({ metadata: { agestyles_info: stored } })]);
  const visible = (await readPublicInfo(scope, { sellerId: "sel_ABC" })).info;
  assert.equal(visible.address.area, privateInfo.address.area);
  assert.equal(visible.address.reference, privateInfo.pickup_reference);
  assert.equal(visible.location, null);
  const own = await fullStoreInfo("sel_ABC", stored);
  const route = t.mock.method(globalThis, "fetch", async () => {
    return Response.json({ routes: [{ km: 6.581, line: [origin] }] });
  });
  const loc = {
    mode: "distance",
    origin: own.location,
    tariff: { distance: { by_route: true, base: 1, per_km: 0.5, max_km: 7 } },
  };
  const quote = await quoteFromLocation({
    delivery: { by_location: { loc } },
    locationId: "loc",
    address: { metadata: { location: { lat: 23.1176342, lng: -82.4311878 } } },
  });
  const [url] = route.mock.calls[0].arguments;
  assert.equal(Number(url.searchParams.get("alat")), origin.lat);
  assert.equal(Number(url.searchParams.get("alon")), origin.lng);
  assert.deepEqual(quote, { ok: true, amount: 4.3, detail: "6,6 km por carretera" });
  assert.doesNotMatch(JSON.stringify({ visible, quote }), /23\.136|82\.387|Calle 26|private_place/);
});
