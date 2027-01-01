import assert from "node:assert/strict";
import test from "node:test";
import { currentSkus } from "../src/lib/movement-skus.ts";

test("the history shows the SKU written in the sheet, or else the one of the offer", () => {
  const skus = currentSkus(
    [
      { id: "renamed", sku: "PR3-VC", variants: [{ id: "v1", sku: "PR3-XXL" }] },
      { id: "imported", sku: "AGS-1-x", variants: [{ id: "v2", sku: null }] },
      { id: "unpriced", sku: "OLD", variants: [{ id: "v3", sku: "NEW" }] },
      { id: "alone", sku: "S-1", variants: [] },
      { id: "bare", sku: null, variants: null },
    ],
    [
      {
        sku: "PR3-VC",
        product_variant: { sku: "PR3-XXL" },
        inventory_item_link: { inventory_item_id: "renamed" },
      },
      {
        sku: "AGS-1",
        product_variant: { sku: null },
        inventory_item_link: [{ inventory_item_id: "imported" }],
      },
    ],
  );
  assert.deepEqual(Object.fromEntries(skus), {
    renamed: "PR3-XXL",
    imported: "AGS-1",
    unpriced: "NEW",
    alone: "S-1",
  });
});
