import assert from "node:assert/strict";
import test from "node:test";
import { createMedusaContainer, Modules } from "@medusajs/framework/utils";
import { asValue } from "@medusajs/framework/awilix";
import { AGESTYLES_INVENTORY_MOVEMENTS_MODULE } from "@agestyles/inventory-movements";
import { AGESTYLES_SALES_COMMISSIONS_MODULE } from "@agestyles/sales-commissions";
import { recordAgentSaleWorkflow } from "../src/workflows/record-agent-sale.ts";

test("commission failure compensates the sale, movements and inventory", async () => {
  const scope = createMedusaContainer();
  const sales = new Set();
  const movements = new Set();
  let stock = 4;
  scope.register({
    [Modules.INVENTORY]: asValue({
      listInventoryLevels: async () => [
        { id: "level", inventory_item_id: "item", location_id: "loc", stocked_quantity: stock },
      ],
      updateInventoryLevels: async (levels) => {
        stock = levels[0].stocked_quantity;
        return levels;
      },
    }),
    [AGESTYLES_INVENTORY_MOVEMENTS_MODULE]: asValue({
      createInventoryMovements: async () => {
        movements.add("m");
        return [{ id: "m" }];
      },
      deleteInventoryMovements: async (ids) => ids.forEach((id) => movements.delete(id)),
    }),
    [AGESTYLES_SALES_COMMISSIONS_MODULE]: asValue({
      createAgentSales: async () => {
        sales.add("s");
        return { id: "s" };
      },
      deleteAgentSales: async (id) => sales.delete(id),
      createCommissionEntries: async () => {
        throw new Error("ledger failed");
      },
    }),
  });
  await assert.rejects(
    recordAgentSaleWorkflow(scope).run({
      input: {
        stock: [{ inventory_item_id: "item", location_id: "loc", stocked_quantity: 3 }],
        movements: [{}],
        sale: {},
        entries: [{}],
      },
    }),
    { message: "ledger failed" },
  );
  assert.equal(sales.size, 0);
  assert.equal(movements.size, 0);
  assert.equal(stock, 4);
});

test("the workflow returns the sale and links each commission to its generated id", async () => {
  const scope = createMedusaContainer();
  scope.register({
    [Modules.INVENTORY]: asValue({}),
    [AGESTYLES_INVENTORY_MOVEMENTS_MODULE]: asValue({ createInventoryMovements: async () => [] }),
    [AGESTYLES_SALES_COMMISSIONS_MODULE]: asValue({
      createAgentSales: async (sale) => ({ ...sale, id: "s" }),
      createCommissionEntries: async (rows) => rows.map((row) => ({ ...row, id: "entry" })),
    }),
  });
  for (const entries of [[], [{ amount: 2 }]]) {
    const { result } = await recordAgentSaleWorkflow(scope).run({
      input: { stock: [], movements: [], sale: { total: 20 }, entries },
    });
    assert.deepEqual(result.sale, { id: "s", total: 20 });
    assert.deepEqual(
      result.entries,
      entries.map((row) => ({ ...row, id: "entry", sale_id: "s" })),
    );
  }
});
