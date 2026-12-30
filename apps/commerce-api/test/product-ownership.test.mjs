import test from "node:test";
import assert from "node:assert/strict";
import { productAccess, worksWithProduct } from "../src/lib/product-ownership.ts";

async function access({
  owner = true,
  status = "published",
  links = ["a"],
  offers = [],
  authors = ["a"],
  member = "m",
  role = null,
  admin = false,
  ask = productAccess,
} = {}) {
  const rows = {
    product: status ? [{ status }] : [],
    product_seller: links.map((seller_id) => ({ seller_id })),
    offer: offers.map((seller_id) => ({ seller_id })),
    product_change_action: authors.map((created_by) => ({ product_change: { created_by } })),
  };
  return ask(
    {
      resolve(name) {
        if (name === "auth")
          return {
            async listAuthIdentities({ app_metadata }) {
              assert.deepEqual(app_metadata, { member_id: "m" });
              return [{ app_metadata: { member_id: "m", user_id: admin ? "user_1" : null } }];
            },
          };
        if (name === "seller")
          return {
            async listSellerMembers(filters) {
              assert.deepEqual(filters, { member_id: "m", seller_id: "a" });
              return [{ member_id: member, seller_id: "a", is_owner: owner, role_id: role }];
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
test("otro rol, un miembro ajeno o una oferta nunca acreditan titularidad", async () => {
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

test("la administración de la tienda lleva sus fichas exclusivas, no las compartidas", async () => {
  const role = "role_seller_administration";
  assert.equal((await access({ owner: false, role })).direct, true);
  assert.equal((await access({ owner: false, role, links: ["a", "b"] })).direct, false);
  assert.equal((await access({ owner: false, role: "role_seller_support" })).direct, false);
});
test("la administración del marketplace cambia cualquier producto que exista", async () => {
  assert.equal((await access({ owner: false, admin: true, links: ["a", "b"] })).direct, true);
  assert.equal((await access({ admin: true, status: null })).direct, false);
});

test("una tienda trabaja con sus borradores sin precio y con lo que vende, no con lo de otra", async () => {
  const works = (entry) => access({ ask: worksWithProduct, owner: false, ...entry });
  assert.equal(await works({ status: "draft", links: [] }), true);
  assert.equal(await works({ links: [], authors: [], offers: ["a", "b"] }), true);
  assert.equal(await works({ status: "draft", links: ["b"], authors: ["b"] }), false);
  assert.equal(await works({ links: [], authors: [], offers: ["b"] }), false);
  assert.equal(await works({ status: null }), false);
});
