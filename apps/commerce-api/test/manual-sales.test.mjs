import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import {
  ContainerRegistrationKeys,
  createMedusaContainer,
  Modules,
} from "@medusajs/framework/utils";
import { asValue } from "@medusajs/framework/awilix";
import { AGESTYLES_INVENTORY_MOVEMENTS_MODULE } from "@agestyles/inventory-movements";
import { AGESTYLES_SALES_COMMISSIONS_MODULE } from "@agestyles/sales-commissions";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      context.parentURL?.includes("/commerce-api/src/") &&
        specifier.startsWith(".") &&
        !specifier.endsWith(".ts")
        ? `${specifier}.ts`
        : specifier,
      context,
    ),
});
const { cancelManualSale, listManualSales } = await import("../src/lib/manual-sales.ts");
const { payAgent } = await import("../src/lib/agent-payments.ts");

test("the filters of Pedidos also read the manual sales, each agent only their own", async () => {
  const ask = async (raw, actor = { sellerId: "shop", memberId: "m", isManager: true }) => {
    let values;
    const pg = { raw: async (_sql, given) => ((values = given), { rows: [{ count: 0 }] }) };
    const page = await listManualSales({ resolve: () => pg }, actor, raw, 5);
    assert.deepEqual([page.rows, page.count], [[], 0]);
    assert(Object.values(values).every((value) => value !== undefined));
    return values;
  };
  const shown = async (raw) => {
    const { kept, reversed } = await ask(raw);
    return [kept, reversed];
  };
  assert.deepEqual(await shown({}), [true, true]);
  assert.deepEqual(await shown({ payment: "paid" }), [true, false]);
  assert.deepEqual(await shown({ stage: "delivered" }), [true, false]);
  assert.deepEqual(await shown({ stage: "canceled" }), [false, true]);
  assert.deepEqual(await shown({ stage: "to_prepare" }), [false, false]);
  assert.deepEqual(await shown({ payment: "to_collect" }), [false, false]);
  assert.equal((await ask({ q: "Yané" })).q, "yane");
  assert.equal((await ask({})).own, "");
  const agent = { sellerId: "shop", memberId: "m", isManager: false, agent: { id: "sagent_a" } };
  assert.equal((await ask({}, agent)).own, "sagent_a,member:m");
  await assert.rejects(ask({}, { ...agent, agent: null }), /agents/);
});

/** One at a time, like the real lock. */
function lock() {
  let last = Promise.resolve();
  return {
    execute: (_keys, run) => {
      const mine = last.then(run);
      last = mine.catch(() => undefined);
      return mine;
    },
  };
}

function store({ line = {}, movements = [], level = true, failLedger = false } = {}) {
  const state = { stock: 1, movements: [...movements], entries: [], withdrawals: [] };
  const sale = {
    id: "asale_1",
    seller_id: "shop",
    agent_id: "sagent_a",
    source: "manual",
    status: "paid",
    currency_code: "usd",
    note: "por WhatsApp",
    total: 32,
    created_at: "2026-12-29T15:00:00.000Z",
    lines: [
      { inventory_item_id: "item", location_id: "loc", title: "Guayabera S", quantity: 2, ...line },
    ],
  };
  state.sale = sale;
  state.entries.push({
    id: "e1",
    sale_id: sale.id,
    agent_id: "sagent_a",
    kind: "earned",
    amount: 2.56,
    product_id: "p",
    units: 2,
  });
  const matches = (row, filters) =>
    Object.entries(filters).every(
      ([key, value]) => typeof value === "object" || row[key] === value,
    );
  const scope = createMedusaContainer();
  scope.register({
    [Modules.LOCKING]: asValue(lock()),
    [ContainerRegistrationKeys.QUERY]: asValue({
      graph: async () => ({ data: [{ id: "loc", name: "Central" }] }),
    }),
    [Modules.INVENTORY]: asValue({
      listInventoryLevels: async () =>
        level
          ? [
              {
                id: "level",
                inventory_item_id: "item",
                location_id: "loc",
                stocked_quantity: state.stock,
              },
            ]
          : [],
      updateInventoryLevels: async ([row]) => {
        state.stock = row.stocked_quantity;
        return [row];
      },
    }),
    [AGESTYLES_INVENTORY_MOVEMENTS_MODULE]: asValue({
      listInventoryMovements: async () => movements,
      createInventoryMovements: async (rows) =>
        rows.map((row) => {
          const written = { ...row, id: `m${state.movements.length}` };
          state.movements.push(written);
          return written;
        }),
      deleteInventoryMovements: async (ids) => {
        state.movements = state.movements.filter(({ id }) => !ids.includes(id));
      },
    }),
    [AGESTYLES_SALES_COMMISSIONS_MODULE]: asValue({
      listSalesAgents: async (filters) =>
        [{ id: "sagent_a", seller_id: "shop", member_id: "ana" }].filter((row) =>
          matches(row, filters),
        ),
      listAgentSales: async (filters) => (matches(sale, filters) ? [{ ...sale }] : []),
      updateAgentSales: async (next) => Object.assign(sale, next),
      listCommissionEntries: async (filters) =>
        state.entries.filter((row) => matches(row, filters)),
      createCommissionEntries: async (rows) => {
        if (failLedger) throw new Error("ledger failed");
        const list = [rows].flat().map((row) => ({ ...row, id: `e${state.entries.length + 1}` }));
        state.entries.push(...list);
        return Array.isArray(rows) ? list : list[0];
      },
      deleteCommissionEntries: async () => undefined,
      listCommissionWithdrawals: async (filters) =>
        state.withdrawals.filter((row) => matches(row, filters)),
      createCommissionWithdrawals: async (row) => {
        const written = { ...row, id: `w${state.withdrawals.length + 1}` };
        state.withdrawals.push(written);
        return written;
      },
      deleteCommissionWithdrawals: async (id) => {
        state.withdrawals = state.withdrawals.filter((row) => row.id !== id);
      },
    }),
  });
  return { scope, state };
}
const owner = { actor: { id: "duena", email: "d@x.com" }, note: "se arrepintió", restock: true };

test("annulling twice at once gives the units and the commission back once", async () => {
  const { scope, state } = store();
  const [first, second] = await Promise.all([
    cancelManualSale(scope, "shop", "asale_1", owner),
    cancelManualSale(scope, "shop", "asale_1", owner),
  ]);
  assert.deepEqual([first.reversed, second.reversed], [2.56, 0]);
  assert.equal(state.stock, 3);
  assert.equal(state.movements.length, 1);
  const [movement] = state.movements;
  assert.equal(movement.type, "alta");
  assert.deepEqual([movement.quantity_before, movement.quantity_after], [1, 3]);
  assert.equal(movement.reason, "Venta manual anulada · se arrepintió");
  assert.equal(movement.location_name, "Central");
  assert.equal(movement.actor_id, "duena");
  assert.equal(state.sale.status, "reversed");
  assert.equal(state.sale.reversed_by, "duena");
  assert.equal(state.sale.restocked, true);
  assert.equal(state.sale.note, "por WhatsApp · Anulada: se arrepintió");
  assert.equal(state.entries.filter(({ kind }) => kind === "reversed").length, 1);
});

test("the store may keep the units out of the stock", async () => {
  const { scope, state } = store({ level: false });
  await cancelManualSale(scope, "shop", "asale_1", { ...owner, restock: false });
  assert.equal(state.stock, 1);
  assert.equal(state.movements.length, 0);
  assert.deepEqual([state.sale.status, state.sale.restocked], ["reversed", false]);
});

test("a failure leaves the sale, the stock and the history as they were", async () => {
  const { scope, state } = store({ failLedger: true });
  await assert.rejects(cancelManualSale(scope, "shop", "asale_1", owner), {
    message: "ledger failed",
  });
  assert.deepEqual([state.stock, state.movements.length, state.sale.status], [1, 0, "paid"]);
  assert.equal(state.sale.reversed_at, null);
});

test("an older sale finds its warehouse in its movement, or says why it cannot", async () => {
  const old = { location_id: undefined };
  const known = store({ line: old, movements: [{ location_id: "loc", delta: -2 }] });
  await cancelManualSale(known.scope, "shop", "asale_1", owner);
  assert.equal(known.state.stock, 3);
  for (const movements of [
    [],
    [
      { location_id: "loc", delta: -2 },
      { location_id: "otro", delta: -2 },
    ],
  ]) {
    const { scope, state } = store({ line: old, movements });
    await assert.rejects(cancelManualSale(scope, "shop", "asale_1", owner), /qué almacén/);
    assert.equal(state.sale.status, "paid");
  }
});

test("another store cannot annul the sale", async () => {
  const { scope, state } = store();
  await assert.rejects(cancelManualSale(scope, "otra", "asale_1", owner), { type: "not_found" });
  assert.equal(state.sale.status, "paid");
});

const pay = { agent_id: "sagent_a", amount: 2, request_id: "pago-0001" };
test("paying an agent twice with the same attempt pays once and debits the balance", async () => {
  const { scope, state } = store();
  const [first, second] = await Promise.all([
    payAgent(scope, "shop", "duena", pay),
    payAgent(scope, "shop", "duena", pay),
  ]);
  assert.deepEqual([first.created, second.created], [true, false]);
  assert.equal(state.withdrawals.length, 1);
  assert.equal(state.withdrawals[0].status, "paid");
  assert.equal(state.withdrawals[0].confirmed_by, "duena");
  assert.equal(state.entries.filter(({ kind }) => kind === "withdrawn").length, 1);
  await assert.rejects(
    payAgent(scope, "shop", "duena", { ...pay, request_id: "pago-0002" }),
    /saldo disponible es 0,56 USD/,
  );
});

test("what an agent already asked for is not paid twice, and a half-written payment is finished", async () => {
  const { scope, state } = store();
  state.withdrawals.push({ id: "w1", agent_id: "sagent_a", status: "requested", amount: 1 });
  await assert.rejects(payAgent(scope, "shop", "duena", pay), /1,56 USD/);
  state.withdrawals = [
    { id: "w1", seller_id: "shop", agent_id: "sagent_a", amount: 2, request_id: "pago-0001" },
  ];
  await payAgent(scope, "shop", "duena", pay);
  const debits = state.entries.filter(({ kind }) => kind === "withdrawn");
  assert.deepEqual(
    debits.map(({ withdrawal_id, amount }) => [withdrawal_id, amount]),
    [["w1", 2]],
  );
});

test("a failed debit leaves no payment, and the agent must be of the store", async () => {
  const { scope, state } = store({ failLedger: true });
  await assert.rejects(payAgent(scope, "shop", "duena", pay), /ledger failed/);
  assert.equal(state.withdrawals.length, 0);
  await assert.rejects(payAgent(scope, "otra", "duena", pay), { type: "not_found" });
  await assert.rejects(payAgent(scope, "shop", "duena", { ...pay, request_id: "x" }), /Intento/);
});
