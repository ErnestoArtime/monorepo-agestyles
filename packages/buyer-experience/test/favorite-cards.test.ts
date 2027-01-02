import assert from "node:assert/strict";
import { test } from "node:test";
import { favoriteCards } from "../src/lib/favorite-cards.ts";

test("only the saved products are asked, 30 at a time and in the order they were saved", async () => {
  const ids = Array.from({ length: 65 }, (_, i) => `prod_${i}`);
  const asked: string[][] = [];
  const found = await favoriteCards(ids, async (productIds, limit) => {
    const group = productIds.split(",");
    asked.push(group);
    assert.ok(group.length <= limit);
    // The server answers in its own order, and without what is no longer published.
    return {
      products: group
        .filter((id) => id !== "prod_3")
        .reverse()
        .map((id) => ({ id })),
    };
  });
  assert.deepEqual(
    asked.map((group) => group.length),
    [30, 30, 5],
  );
  assert.deepEqual(
    found.map(({ id }) => id),
    ids.filter((id) => id !== "prod_3"),
  );
});

test("a failed page fails the whole read, instead of hiding favourites", async () => {
  const ids = Array.from({ length: 31 }, (_, i) => `prod_${i}`);
  await assert.rejects(
    favoriteCards(ids, async (productIds) => {
      if (productIds === "prod_30") throw new Error("offline");
      return { products: [] };
    }),
  );
});
