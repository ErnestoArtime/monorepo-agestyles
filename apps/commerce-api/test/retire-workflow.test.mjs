import assert from "node:assert/strict";
import test from "node:test";
import { asValue } from "@medusajs/framework/awilix";
import { createMedusaContainer } from "@medusajs/framework/utils";
import { AGESTYLES_INVENTORY_MOVEMENTS_MODULE } from "@agestyles/inventory-movements";
import {
  confirmRetiringVariantsWorkflow,
  deleteUnsoldProductWorkflow,
  stageRetiringVariantsWorkflow,
} from "../src/workflows/retire-variants.ts";

test("a variant that could not be retired keeps no «baja» in the history", async () => {
  for (const [workflow, input] of [
    [stageRetiringVariantsWorkflow, { change: { product_id: "p", actions: [] } }],
    [confirmRetiringVariantsWorkflow, { change_id: "c", confirmed_by: "u" }],
    [deleteUnsoldProductWorkflow, { product_id: "p", seller_id: "s", note: "n" }],
  ]) {
    const rows = new Set();
    let written = 0;
    const scope = createMedusaContainer();
    scope.register({
      [AGESTYLES_INVENTORY_MOVEMENTS_MODULE]: asValue({
        createInventoryMovements: async (list) => {
          written += list.length;
          list.forEach((_, n) => rows.add(`m${n}`));
          return list.map((_, n) => ({ id: `m${n}` }));
        },
        deleteInventoryMovements: async (ids) => ids.forEach((id) => rows.delete(id)),
      }),
      // Whatever comes after the «baja» fails.
      query: asValue({
        graph: async () => {
          throw new Error("database gone");
        },
      }),
      productEdit: asValue({}),
    });
    await assert.rejects(
      workflow(scope).run({ input: { movements: [{ delta: -5 }], offer_ids: ["o"], ...input } }),
    );
    assert.equal(written, 1);
    assert.equal(rows.size, 0);
  }
});
