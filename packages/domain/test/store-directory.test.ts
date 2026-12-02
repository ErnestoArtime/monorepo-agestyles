import assert from "node:assert/strict";
import {
  distanceLabel,
  municipalityCounts,
  searchDirectory,
  storeLocation,
  storeMunicipality,
  type DirectoryStore,
} from "../src/store-directory.ts";

/** Run with `node test/store-directory.test.ts` (Node 24 strips the types). */

const base = {
  handle: null,
  description: null,
  logo: null,
  banner: null,
  pickup: true,
  sales_mode: "marketplace" as const,
  whatsapp: null,
};
const stores: DirectoryStore[] = [
  {
    ...base,
    id: "sel_a",
    name: "Zapatería Playa",
    municipality: "Playa",
    location: { lat: 23.1, lng: -82.43 },
    delivery: true,
  },
  {
    ...base,
    id: "sel_b",
    name: "Belleza Vedado",
    description: "Perfumería y maquillaje",
    municipality: "Plaza de la Revolución",
    location: { lat: 23.135, lng: -82.385 },
    delivery: false,
  },
  {
    ...base,
    id: "sel_c",
    name: "Arte Sin Mapa",
    municipality: "Playa",
    location: null,
    delivery: true,
  },
  {
    ...base,
    id: "sel_d",
    name: "Cerca del Capitolio",
    municipality: "Centro Habana",
    location: { lat: 23.1352, lng: -82.3596 },
    delivery: true,
  },
];

// The municipality comes from the zone, then the city, ignoring accents and case.
assert.equal(storeMunicipality({ area: "plaza de la revolucion" }), "Plaza de la Revolución");
assert.equal(storeMunicipality({ area: "Vedado", city: "Playa" }), "Playa");
assert.equal(storeMunicipality({ area: "Vedado", city: "Santiago" }), null);
assert.equal(storeMunicipality({}), null);

assert.deepEqual(storeLocation({ lat: "23.1", lng: "-82.4" }), { lat: 23.1, lng: -82.4 });
assert.equal(storeLocation({ lat: 99, lng: 0 }), null);
assert.equal(storeLocation(null), null);

// Without a position: alphabetical.
assert.deepEqual(
  searchDirectory(stores).map((store) => store.id),
  ["sel_c", "sel_b", "sel_d", "sel_a"],
);

// By municipality, by service and by text (accents ignored).
assert.deepEqual(
  searchDirectory(stores, { municipality: "Playa" }).map((store) => store.id),
  ["sel_c", "sel_a"],
);
assert.deepEqual(
  searchDirectory(stores, { delivery: true }).map((store) => store.id),
  ["sel_c", "sel_d", "sel_a"],
);
assert.deepEqual(
  searchDirectory(stores, { query: "PERFUMERIA" }).map((store) => store.id),
  ["sel_b"],
);

// Nearest first; the store without a map point goes last and has no distance.
const near = searchDirectory(stores, { near: { lat: 23.136, lng: -82.36 } });
assert.deepEqual(
  near.map((store) => store.id),
  ["sel_d", "sel_b", "sel_a", "sel_c"],
);
assert.equal(near[0]?.distance_km, 0.1);
assert.equal(near.at(-1)?.distance_km, null);
// Combined: nearest within a municipality.
assert.deepEqual(
  searchDirectory(stores, { municipality: "Playa", near: { lat: 23.1, lng: -82.43 } }).map(
    (store) => store.id,
  ),
  ["sel_a", "sel_c"],
);

assert.deepEqual(municipalityCounts(stores), [
  { municipality: "Centro Habana", count: 1 },
  { municipality: "Playa", count: 2 },
  { municipality: "Plaza de la Revolución", count: 1 },
]);

assert.equal(distanceLabel(null), null);
assert.equal(distanceLabel(0.04), "a menos de 100 m");
assert.equal(distanceLabel(2.34), "a 2,3 km");

console.log("store-directory: ok");
