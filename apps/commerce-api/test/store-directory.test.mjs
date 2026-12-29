import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const { listPublicDirectory } = await import("../src/lib/store-directory.ts");

/** A container whose query graph returns the given sellers and records what was asked. */
function scopeWith(sellers) {
  const asked = [];
  return {
    asked,
    resolve: () => ({
      graph: async (input) => {
        asked.push(input);
        return { data: sellers };
      },
    }),
  };
}

test("lists open stores with municipality, map point and services from their information", async () => {
  const scope = scopeWith([
    {
      id: "sel_1",
      name: "Moda Malecón",
      handle: "moda-malecon",
      description: "Ropa",
      logo: null,
      banner: null,
      metadata: {
        agestyles_info: {
          fulfillment: { pickup: true, delivery: true, delivery_note: null },
          address: { line: "Calle 1", area: "centro habana", city: "La Habana" },
          location: { lat: 23.14, lng: -82.37 },
        },
      },
    },
    { id: "sel_2", name: "Sin información", metadata: null },
    {
      id: "sel_3",
      name: "Punto inventado",
      metadata: {
        agestyles_info: {
          address: { area: "Santiago de Cuba" },
          location: { lat: 500, lng: 0 },
        },
      },
    },
  ]);
  const stores = await listPublicDirectory(scope);

  assert.deepEqual(scope.asked[0].filters, { status: "open" }, "only open stores");
  assert.deepEqual(stores[0], {
    id: "sel_1",
    handle: "moda-malecon",
    name: "Moda Malecón",
    description: "Ropa",
    logo: null,
    banner: null,
    municipality: "Centro Habana",
    location: { lat: 23.14, lng: -82.37 },
    pickup: true,
    delivery: true,
    sales_mode: "marketplace",
    closure: null,
    whatsapp: null,
  });
  // A store that published nothing still shows, without zone or services.
  assert.equal(stores[1].municipality, null);
  assert.equal(stores[1].location, null);
  assert.equal(stores[1].delivery, false);
  // Municipality outside La Habana and an impossible point are dropped, not shown.
  assert.equal(stores[2].municipality, null);
  assert.equal(stores[2].location, null);
  // The directory never carries the raw metadata or other private fields.
  assert.equal("metadata" in stores[0], false);
});
