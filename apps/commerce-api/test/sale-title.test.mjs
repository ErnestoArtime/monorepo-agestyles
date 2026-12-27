import assert from "node:assert/strict";
import { test } from "node:test";
import { saleTitle } from "../src/lib/sale-title.ts";

test("a sale or a movement names the product, with its variant when it has several", () => {
  assert.equal(saleTitle("Guayabera", "M / Blanco"), "Guayabera · M / Blanco");
  for (const single of [null, "", "Default", "Default variant", "Única", "Guayabera"])
    assert.equal(saleTitle("Guayabera", single), "Guayabera");
});
