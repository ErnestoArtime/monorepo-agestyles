import assert from "node:assert/strict";
import test from "node:test";
import { groupSeedOffersBySeller } from "../src/scripts/seed-offer-batches.ts";

test("mixed demo offers partition by exact seller without losing or duplicating rows", () => {
  const offers = [
    { seller_id: "synthetic-b", sku: "b1", stock: 7 },
    { seller_id: "synthetic-a", sku: "a1", stock: 5 },
    { seller_id: "synthetic-c", sku: "c1", stock: 13 },
    { seller_id: "synthetic-b", sku: "b2", stock: 0 },
    { seller_id: "synthetic-a", sku: "a2", stock: 1 },
  ];
  const grouped = groupSeedOffersBySeller(offers);
  assert.deepEqual(grouped, [[offers[0], offers[3]], [offers[1], offers[4]], [offers[2]]]);
  assert.equal(new Set(grouped.flat()).size, offers.length);
  assert.equal(grouped.flat().length, offers.length);
  for (const batch of grouped) {
    assert.equal(new Set(batch.map((x) => x.seller_id)).size, 1);
  }
  assert.deepEqual(groupSeedOffersBySeller([]), []);
  assert.deepEqual(groupSeedOffersBySeller([offers[2]]), [[offers[2]]]);
});
test("duplicate seller SKU and missing identities fail closed before workflow", () => {
  assert.throws(() =>
    groupSeedOffersBySeller([
      { seller_id: "a", sku: "x" },
      { seller_id: "a", sku: "x" },
    ]),
  );
  assert.throws(() => groupSeedOffersBySeller([{ seller_id: "", sku: "x" }]));
  assert.throws(() => groupSeedOffersBySeller([{ seller_id: "a", sku: "" }]));
});
