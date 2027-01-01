import assert from "node:assert/strict";
import { test } from "node:test";
import { inHavana, lookupPlaces, placeAddress } from "../src/places.ts";

test("a place fills the street without repeating its municipality", () => {
  const area = "Plaza de la Revolución";
  assert.deepEqual(placeAddress({ label: "Calle 13 e/ Calle M y Calle L", area }), {
    line: "Calle 13 e/ Calle M y Calle L",
    area,
  });
  assert.equal(
    placeAddress({ label: "Calle 13 · N.º 51 · Plaza de la Revolución", area }).line,
    "Calle 13 #51",
  );
  assert.deepEqual(placeAddress({ label: "Cotorro", area: "Cotorro" }), {
    line: "",
    area: "Cotorro",
  });
});

test("only places of a known municipality come back", async () => {
  const good = { lat: 23.1, lng: -82.4, label: "36", area: "Playa" };
  const client = { fetch: async () => ({ places: [good, { ...good, area: "Santa Clara" }] }) };
  assert.deepEqual(await lookupPlaces(client as never, { query: "calle 36" }), [good]);
  assert.equal(inHavana(good), true);
  assert.equal(inHavana({ lat: 40.4, lng: -3.7 }), false);
});

test("neighborhood selection excludes streets, invalid centers and legacy street responses", async () => {
  const zone = {
    area: "Plaza de la Revolución",
    label: "Vedado · Plaza de la Revolución",
    lat: 23.1363585,
    lng: -82.3879702,
    zone: true,
  };
  const client = {
    fetch: async () => ({
      places: [
        { ...zone, zone: undefined, label: "Calle 23" },
        { ...zone, lat: 21 },
        { ...zone, lng: Number.NaN },
        zone,
      ],
    }),
  };
  assert.deepEqual(await lookupPlaces(client as never, { query: "Vedado", zonesOnly: true }), [
    zone,
  ]);
});
