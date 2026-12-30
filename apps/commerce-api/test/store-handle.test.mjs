import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHandle, pickHandle, storeSlug } from "../src/lib/store-handle-rules.ts";

test("a clean address, with a short number only when it is taken (AG-253)", () => {
  assert.equal(storeSlug("Dulces de Yanét & Co."), "dulces-de-yanet-co");
  assert.equal(storeSlug("🍰"), "tienda");
  assert.equal(pickHandle("dulces", new Set(["otra"])), "dulces");
  assert.equal(pickHandle("dulces", new Set(["dulces", "dulces-2"])), "dulces-3");
  const long = storeSlug("a".repeat(60));
  assert.ok(pickHandle(long, new Set([long])).length <= 40);
});

test("the address written by the administration", () => {
  assert.equal(parseHandle(" @Dulces-Yanet "), "dulces-yanet");
  for (const wrong of ["ab", "con espacio", "-x-", "a--b", "ñandú", "a".repeat(41), 5, null])
    assert.equal(parseHandle(wrong), null);
});
