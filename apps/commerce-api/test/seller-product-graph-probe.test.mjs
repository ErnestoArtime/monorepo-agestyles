import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";
const { readProductGraphPages, productContract } =
  await import("../src/lib/seller-product-graph-probe.ts");
const data = [
  {
    id: "a",
    title: "A",
    variants: [
      { id: "v2", sku: null },
      { id: "v1", sku: "A1" },
    ],
  },
  { id: "b", title: "B" },
  { id: "c", title: "C" },
];
const port =
  (all = data) =>
  async ({ pagination: { skip, take, order }, filters }) => {
    assert.deepEqual(order, { id: "ASC" });
    assert.deepEqual(filters, { seller_id: "sA" });
    return { data: all.slice(skip, skip + take), metadata: { count: all.length, skip } };
  };
test("bounded Graph pages exact count, stable order and identity", async () => {
  const rows = await readProductGraphPages(port(), "product", ["id"], { seller_id: "sA" }, 2, 4);
  assert(rows.complete);
  assert.equal(rows.count, 3);
  assert.deepEqual(rows.data, data);
  const limited = await readProductGraphPages(port(), "product", ["id"], { seller_id: "sA" }, 2, 2);
  assert(!limited.complete);
  assert.equal(limited.partialReason, "limit");
  assert.equal(limited.data.length, 2);
});
test("missing metadata, count change, duplicate and oversize page cannot be complete", async () => {
  for (const broken of [
    async () => ({ data: [data[0]] }),
    async ({ pagination: { skip, take } }) => ({
      data: data.slice(skip, skip + take),
      metadata: { count: skip ? 4 : 3, skip },
    }),
    port([data[0], data[0], data[2]]),
    async ({ pagination: { skip } }) => ({ data, metadata: { count: 3, skip } }),
  ]) {
    const result = await readProductGraphPages(
      broken,
      "product",
      ["id"],
      { seller_id: "sA" },
      2,
      4,
    );
    assert(!result.complete);
    assert(result.partialReason);
  }
});
test("contract normalizes only ordering and null SKU, not product identities", () => {
  const equivalent = [...data]
    .reverse()
    .map((x) => ({ ...x, variants: x.variants?.slice().reverse() }));
  assert.deepEqual(productContract(data), productContract(equivalent));
  assert.notDeepEqual(
    productContract(data),
    productContract(data.map((x) => ({ ...x, id: x.id + "foreign" }))),
  );
});
