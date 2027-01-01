import assert from "node:assert/strict";
import test from "node:test";
import { tellApart } from "../lib/admin-categories.ts";

const category = (id, name, parent_category_id = null, more = {}) => ({
  id,
  name,
  parent_category_id,
  ...more,
});
const names = (list) => tellApart(list).map(({ name }) => name);

test("twins of the same branch say what makes them different", () => {
  assert.deepEqual(
    names([
      category("a", "Moda", null, { is_active: true, product_count: 12 }),
      category("b", "moda ", null, { is_active: false, product_count: 1 }),
      category("c", "Ropa", "a", { product_count: 3 }),
      category("d", "Ropa", "b", { product_count: 4 }),
    ]),
    // The two «Ropa» are already told apart by their branch.
    ["Moda (12 productos)", "moda (oculta, 1 producto)", "Ropa", "Ropa"],
  );
});

test("without anything to tell them apart the names stay as they are", () => {
  assert.deepEqual(names([category("a", "Moda"), category("b", "Moda")]), ["Moda", "Moda"]);
});
