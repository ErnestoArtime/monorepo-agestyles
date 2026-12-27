import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createMedusaContainer, Modules } from "@medusajs/framework/utils";
import { asValue } from "@medusajs/framework/awilix";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  ledgerBalance,
  validateWithdrawal,
} from "@agestyles/sales-commissions";

const hooks = registerHooks({
  resolve(name, context, next) {
    if (
      context.parentURL?.endsWith("/returns/route.ts") &&
      ["@medusajs/medusa/core-flows", "@mercurjs/core/workflows"].includes(name)
    )
      return next(new URL("./fixtures/return-flows.mjs", import.meta.url).href, context);
    if (
      name.startsWith(".") &&
      /\/(agent-online-sales|settle-agent-sale|notifications)$/.test(name)
    )
      return next(name + ".ts", context);
    return next(name, context);
  },
});
const { POST } = await import("../src/api/admin/agestyles/orders/[id]/returns/route.ts");
const { creditOnlineAgentSale, reverseAgentSale } =
  await import("../src/lib/agent-online-sales.ts");
hooks.deregister();

function fixture(status = "paid") {
  const scope = createMedusaContainer();
  const sale = {
    id: "sale",
    order_id: "order",
    agent_id: "agent",
    seller_id: "shop",
    currency_code: "usd",
    source: "online",
    status,
    total: 30,
    lines: [
      {
        item_id: "line",
        product_id: "product",
        variant_id: "blue",
        quantity: 3,
        unit_price: 10,
        ...(status === "paid" ? { commission: 3 } : {}),
      },
    ],
  };
  const earned = { kind: "earned", amount: 3, units: 3, product_id: "product", sale_id: "sale" };
  const ledger = status === "paid" ? [earned, { kind: "withdrawn", amount: 3 }] : [];
  const returns = [];
  const locks = new Set();
  const receipt = {
    stock: 5,
    quantity: 1,
    get id() {
      return "return-" + returns.length;
    },
    receive(id) {
      returns.push({
        id,
        status: "received",
        items: [{ item_id: "line", quantity: this.quantity, received_quantity: this.quantity }],
      });
    },
    undo(id) {
      assert.equal(returns.pop().id, id);
    },
  };
  const service = {
    listAgentSales: (filters) =>
      Object.entries(filters).every(([key, value]) => sale[key] === value)
        ? [structuredClone(sale)]
        : [],
    listCommissionEntries: () => ledger.filter((entry) => entry.sale_id === sale.id),
    listCommissionRules: () => [{ id: "rule", product_id: null, kind: "percent", value: 10 }],
    updateAgentSales(input) {
      assert(locks.has("agestyles-agent:agent"));
      Object.assign(sale, input);
      return structuredClone(sale);
    },
    createCommissionEntries(entries) {
      assert(locks.has("agestyles-agent:agent"));
      ledger.push(...entries);
      return entries.map((entry, i) => ({ ...entry, id: "ledger-" + i }));
    },
  };
  const graph = {
    order_seller: [{ seller_id: "shop" }],
    stock_location_seller: [{ stock_location_id: "shop-loc" }],
    order: [
      {
        id: "order",
        status: "completed",
        items: [
          {
            id: "line",
            quantity: 3,
            detail: { delivered_quantity: 3 },
            offer: {
              id: "offer",
              seller_id: "shop",
              inventory_item_link: [
                {
                  required_quantity: 1,
                  inventory_item: { id: "stock", location_levels: [{ location_id: "shop-loc" }] },
                },
              ],
            },
          },
        ],
        fulfillments: [
          { location_id: "shop-loc", delivered_at: new Date(), items: [{ line_item_id: "line" }] },
        ],
      },
    ],
    return: returns,
  };
  scope.register({
    query: asValue({ graph: ({ entity }) => ({ data: graph[entity] }) }),
    receipt: asValue(receipt),
    [Modules.INVENTORY]: asValue({
      adjustInventory([{ inventoryItemId, locationId, adjustment }]) {
        assert.equal(inventoryItemId, "stock");
        assert.equal(locationId, "shop-loc");
        assert(locks.has(inventoryItemId));
        receipt.stock += Number(adjustment);
        return [];
      },
    }),
    [Modules.LOCKING]: asValue({
      async execute(keys, fn) {
        const ids = [keys].flat();
        ids.forEach((id) => locks.add(id));
        try {
          return await fn();
        } finally {
          ids.forEach((id) => locks.delete(id));
        }
      },
    }),
    [AGESTYLES_SALES_COMMISSIONS_MODULE]: asValue(service),
  });
  const receive = (quantity, remaining) => {
    receipt.quantity = quantity;
    return POST(
      {
        scope,
        params: { id: "order" },
        auth_context: { actor_type: "user", actor_id: "admin" },
        body: { item_id: "line", quantity, remaining, reason: "Prueba de devolución" },
      },
      { json() {} },
    );
  };
  return { receive, sale, scope, ledger, receipt, returns, service, graph };
}

test("a received partial return offsets future earnings, retries and a later reversal never double-debit", async () => {
  const { receive, sale, scope, ledger, receipt } = fixture();
  await receive(1, 3);
  assert.equal(receipt.stock, 6);
  assert.equal(sale.total, 20);
  assert.equal(sale.status, "paid");
  assert.equal(sale.lines[0].commission, 2);
  assert.equal(ledgerBalance(ledger), -1);
  assert.equal(ledgerBalance([...ledger, { kind: "earned", amount: 2 }]), 1);
  await assert.rejects(receive(1, 3), /Cantidad no disponible/);
  assert.equal(receipt.stock, 6);
  assert.equal(ledger.length, 3);
  assert.equal((await reverseAgentSale(scope, sale.id)).reversed, 2);
  assert.equal(ledgerBalance(ledger), -3);
  await receive(2, 2);
  assert.equal(receipt.stock, 8);
  assert.equal(ledger.length, 4);
});

test("ledger failure compensates the receipt, inventory, net sales and quantities", async () => {
  const { receive, sale, ledger, receipt, returns, service } = fixture();
  const before = structuredClone(sale);
  service.createCommissionEntries = () => {
    throw new Error("ledger failed");
  };
  await assert.rejects(receive(1, 3), { message: "ledger failed" });
  assert.deepEqual(sale, before);
  assert.equal(receipt.stock, 5);
  assert.equal(returns.length, 0);
  assert.equal(ledger.length, 2);
});

test("payment after a full receipt credits and reverses in the same settlement", async () => {
  const { receive, sale, ledger, scope } = fixture("pending");
  await receive(3, 3);
  assert.equal(ledger.length, 0);
  assert.equal((await creditOnlineAgentSale(scope, "order")).commission, 0);
  assert.equal(sale.status, "reversed");
  assert.deepEqual(
    ledger.map((entry) => entry.kind),
    ["earned", "reversed"],
  );
  assert.equal(await creditOnlineAgentSale(scope, "order"), null);
  assert.equal(ledgerBalance(ledger), 0);
});

test("do not receive an offer missing its stock link or a component at the original location", async () => {
  const { graph, receive, receipt, ledger } = fixture();
  const offer = graph.order[0].items[0].offer;
  offer.inventory_item_link.push({ inventory_item: { id: "second", location_levels: [] } });
  await assert.rejects(receive(1, 3), /Cantidad no disponible/);
  offer.inventory_item_link.pop();
  offer.seller_id = "another-shop";
  await assert.rejects(receive(1, 3), /Cantidad no disponible/);
  offer.seller_id = "shop";
  offer.inventory_item_link = [];
  await assert.rejects(receive(1, 3), /Cantidad no disponible/);
  assert.equal(receipt.stock, 5);
  assert.equal(ledger.length, 2);
});

test("stock returns without an agent, but never changes another shop's ledger", async () => {
  const { sale, receive, receipt, ledger, service } = fixture();
  sale.seller_id = "another-shop";
  await assert.rejects(receive(1, 3), /tienda del pedido/);
  assert.equal(receipt.stock, 5);
  service.listAgentSales = () => [];
  await receive(1, 3);
  assert.equal(receipt.stock, 6);
  assert.equal(ledger.length, 2);
});

test("two receipts exhaust the original sale once and leave the prior withdrawal intact", async () => {
  const { receive, sale, scope, ledger, receipt } = fixture();
  await receive(1, 3);
  await receive(2, 2);
  assert.equal(receipt.stock, 8);
  assert.equal(sale.status, "reversed");
  assert.equal(sale.total, 0);
  assert.equal((await reverseAgentSale(scope, sale.id)).reversed, 0);
  assert.equal(ledgerBalance(ledger), -3);
  assert.deepEqual(ledger[1], { kind: "withdrawn", amount: 3 });
  assert.throws(() => validateWithdrawal(1, ledgerBalance(ledger)), /saldo disponible/);
  assert.deepEqual(
    ledger.slice(2).map((entry) => [entry.sale_id, entry.agent_id, entry.kind, entry.amount]),
    [
      ["sale", "agent", "reversed", 1],
      ["sale", "agent", "reversed", 2],
    ],
  );
});

test("unconfirmed receipt cannot debit a commission", async () => {
  const { receive, ledger, receipt, returns } = fixture();
  const confirm = receipt.receive.bind(receipt);
  receipt.receive = (id) => {
    confirm(id);
    returns[0].status = "requested";
  };
  await assert.rejects(receive(1, 3), {
    message: "No se pudo confirmar la recepción de las unidades.",
  });
  assert.equal(receipt.stock, 5);
  assert.equal(returns.length, 0);
  assert.equal(ledger.length, 2);
});
