import assert from "node:assert/strict";
import test from "node:test";
import { initialVariant } from "../src/lib/initial-variant.ts";

const variants = [{ id: "S" }, { id: "M" }, { id: "L" }];

test("opens on the first size a store can sell", () => {
  const offers = [
    { variant_id: "S", in_stock: false, inventory_quantity: 0 },
    { variant_id: "L", in_stock: true, inventory_quantity: 2 },
    { variant_id: "M", in_stock: true, inventory_quantity: 1 },
  ];
  assert.equal(initialVariant(variants, offers)?.id, "M");
});

test("the size asked for wins, even if it is sold out", () => {
  assert.equal(initialVariant(variants, [{ variant_id: "M" }], "S")?.id, "S");
});

test("without offers, or if they could not be read, it opens on the first one", () => {
  assert.equal(initialVariant(variants, null)?.id, "S");
  assert.equal(initialVariant(variants, [{ variant_id: "M", inventory_quantity: 0 }])?.id, "S");
  assert.equal(initialVariant([], []), undefined);
});
