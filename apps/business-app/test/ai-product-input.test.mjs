import assert from "node:assert/strict";
import test from "node:test";
import { specificationInput, writingInput } from "../lib/ai-product-input.ts";

test("writing and search send the edited identity without private notes", () => {
  assert.deepEqual(writingInput("  Polo ", " Lefties ", " "), {
    title: "Polo",
    brand: "Lefties",
    category: undefined,
  });
});

test("long saved product fields stay within each AI endpoint's limits", () => {
  const long = "x".repeat(5000);
  const input = specificationInput("pcat_1", long, long, long, long);
  assert.equal(input.category_id, "pcat_1");
  assert.equal(input.description.length, 2000);
  assert.equal(input.brand.length, 60);
  assert.equal(input.title.length, 120);
  assert.equal(input.category.length, 120);
  assert.equal(writingInput(long, long, long).category.length, 60);
});
