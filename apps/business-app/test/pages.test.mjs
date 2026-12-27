import assert from "node:assert/strict";
import test from "node:test";
import { fetchAll } from "../lib/pages.ts";

const all = Array.from({ length: 207 }, (_, index) => ({ id: `item_${index}` }));
const server = (withCount) => {
  const asked = [];
  return {
    asked,
    request: async (path) => {
      const query = new URL(path, "http://x").searchParams;
      const [limit, offset] = [Number(query.get("limit")), Number(query.get("offset"))];
      asked.push(offset);
      return { items: all.slice(offset, offset + limit), ...(withCount ? { count: 207 } : {}) };
    },
  };
};

test("reads every page, with or without a total", async () => {
  for (const withCount of [true, false]) {
    const { request, asked } = server(withCount);
    const result = await fetchAll(request, "/items?fields=id", "items");
    assert.equal(result.rows.length, 207);
    assert.equal(result.complete, true);
    assert.deepEqual(asked, [0, 100, 200]);
  }
});

test("says when it stopped before the end", async () => {
  const result = await fetchAll(server(true).request, "/items", "items", { max: 200 });
  assert.equal(result.rows.length, 200);
  assert.equal(result.complete, false);
});
