import assert from "node:assert/strict";
import test from "node:test";
import { storeInitials } from "../lib/store-initials.ts";

test("initials tell stores with a shared prefix apart", () => {
  assert.equal(storeInitials("Demo · Moda Malecón"), "MM");
  assert.equal(storeInitials("Demo · Bodega La Esquina"), "BE");
  assert.equal(storeInitials("AgeStyles"), "A");
  assert.equal(storeInitials(""), "T");
});
