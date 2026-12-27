import test from "node:test";
import assert from "node:assert/strict";
import { productAccess } from "../src/lib/product-ownership.ts";

async function access({
  owner = true,
  status = "published",
  links = ["a"],
  offers = [],
  authors = ["a"],
  member = "m",
} = {}) {
  const rows = {
    product: status ? [{ status }] : [],
    product_seller: links.map((seller_id) => ({ seller_id })),
    offer: offers.map((seller_id) => ({ seller_id })),
    product_change_action: authors.map((created_by) => ({ product_change: { created_by } })),
  };
  return productAccess(
    {
      resolve(name) {
        if (name === "seller")
          return {
            async listSellerMembers(filters) {
              assert.deepEqual(filters, { member_id: "m", seller_id: "a" });
              return [{ member_id: member, seller_id: "a", is_owner: owner }];
            },
          };
        return {
          async graph({ entity, filters }) {
            assert.equal(entity === "product" ? filters.id : filters.product_id, "p");
            if (entity === "product_change_action") assert.equal(filters.action, "PRODUCT_ADD");
            return { data: rows[entity] };
          },
        };
      },
    },
    "a",
    "m",
    "p",
  );
}

test("el titular puede editar una ficha exclusiva y publicar su borrador aún sin ofertas", async () => {
  assert.equal((await access()).direct, true);
  assert.equal((await access({ status: "draft", links: [] })).direct, true);
  assert.equal((await access({ authors: [], offers: ["a"] })).direct, true);
});
test("un administrador, un miembro ajeno o una oferta nunca acreditan titularidad", async () => {
  for (const entry of [
    { owner: false },
    { member: "otro" },
    { status: null },
    { links: [], offers: ["a"] },
    { links: ["a", "b"] },
    { offers: ["b"] },
    { authors: ["b"] },
    { status: "draft", links: [], authors: [], offers: ["a"] },
  ]) {
    assert.equal((await access(entry)).direct, false, JSON.stringify(entry));
  }
});
