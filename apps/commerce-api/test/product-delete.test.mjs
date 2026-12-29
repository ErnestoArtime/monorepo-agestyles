import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Modules } from "@medusajs/framework/utils";

const ran = (globalThis.__ran = []);
const flow = (name) =>
  `export const ${name}=()=>({run:async(x)=>{globalThis.__ran.push(["${name}",x.input]);return{result:{}}}});`;
const js = (code) => ({
  shortCircuit: true,
  url: `data:text/javascript,${encodeURIComponent(code)}`,
});
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@medusajs/medusa/core-flows") return js(flow("updateProductsWorkflow"));
    if (specifier === "@mercurjs/core/workflows")
      return js(flow("cancelProductChangeWorkflow") + flow("recordProductAuditChangeWorkflow"));
    if (specifier.endsWith("/workflows/retire-variants"))
      return js(flow("deleteUnsoldProductWorkflow"));
    if (specifier.startsWith("./") && context.parentURL?.includes("/src/lib/"))
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { applyLifecycle } = await import("../src/lib/product-lifecycle.ts");
hooks.deregister();

const actor = { sellerId: "shop", memberId: "me" };

/** One product with 5 units; `patch` changes what the store has around it. */
function fixture(patch = {}) {
  ran.length = 0;
  const locked = [];
  const data = {
    product: [{ id: "p", status: "published", metadata: null, variants: [{ id: "v" }] }],
    offer: [{ id: "o", seller_id: "shop" }],
    product_seller: [{ seller_id: "shop" }],
    product_change_action: [{ id: "add" }],
    product_change: [{ id: "waiting" }],
    member: [{ email: "duena@tienda.cu" }],
    product_variant: [
      {
        id: "v",
        title: "M",
        product: { title: "Camiseta" },
        inventory_items: [
          {
            inventory_item_id: "i",
            inventory: {
              sku: "M1",
              location_levels: [
                {
                  location_id: "l",
                  stocked_quantity: 5,
                  reserved_quantity: patch.reserved ?? 0,
                },
              ],
            },
          },
        ],
      },
    ],
    inventory_item_seller: [{ inventory_item_id: "i", seller_id: "shop" }],
    stock_location: [{ id: "l", name: "Almacén" }],
    order_item: [{ order_id: "ord", item_id: "line" }],
    order: [
      {
        id: "ord",
        status: "pending",
        created_at: "2026-12-01",
        items: [{ id: "line", variant_id: "v", quantity: 2 }],
        fulfillments: [{ items: [{ line_item_id: "line" }] }],
      },
    ],
    ...patch.data,
  };
  const services = {
    [Modules.LOCKING]: {
      execute: async (keys, run) => {
        locked.push(...[keys].flat());
        return run();
      },
    },
    [Modules.ORDER]: { listOrderLineItems: async () => patch.lines ?? [] },
    agestylesSalesCommissions: { listAgentSales: async () => patch.agentSales ?? [] },
    agestylesInventoryMovements: { listInventoryMovements: async () => patch.manual ?? [] },
  };
  const scope = {
    resolve: (key) => services[key] ?? { graph: async ({ entity }) => ({ data: data[entity] }) },
  };
  return { scope, locked };
}

test("deleting writes the units that are lost, with the stock held still", async () => {
  const { scope, locked } = fixture();
  const result = await applyLifecycle(scope, actor, "p", "delete");
  assert.equal(result.deleted, true);
  assert.deepEqual(locked, ["agestyles-inventory:i:l"]);
  assert.deepEqual(
    ran.map(([name]) => name),
    ["cancelProductChangeWorkflow", "deleteUnsoldProductWorkflow"],
  );
  const { movements, offer_ids } = ran[1][1];
  assert.deepEqual(offer_ids, ["o"]);
  assert.deepEqual(
    movements.map(({ type, delta, title, actor_email }) => [type, delta, title, actor_email]),
    [["baja", -5, "Camiseta · M", "duena@tienda.cu"]],
  );
});

test("what was ever sold, by any way, is not deleted", async () => {
  for (const [patch, message] of [
    [{ lines: [{ id: "line", variant_id: "v" }], data: { order: [] } }, /Archívalo/],
    [{ agentSales: [{ id: "s", lines: [{ product_id: "p" }] }] }, /Archívalo/],
    [{ manual: [{ id: "m" }] }, /Archívalo/],
    [{ reserved: 1 }, /1 unidad en pedidos abiertos/],
    // Prepared: nothing is reserved any more, but it has not been delivered.
    [{ lines: [{ id: "line", variant_id: "v" }] }, /2 unidades en pedidos abiertos/],
    [{ data: { offer: [{ id: "x", seller_id: "other" }] } }, /Otra tienda/],
  ]) {
    const { scope } = fixture(patch);
    await assert.rejects(applyLifecycle(scope, actor, "p", "delete"), message);
    assert.deepEqual(ran, []);
  }
});

test("hiding leaves a trace, and a store never loses sight of its own product", async () => {
  const { scope } = fixture({ data: { product_change_action: [] } });
  assert.equal((await applyLifecycle(scope, actor, "p", "hide")).product_status, "draft");
  const [[, audit], [, update]] = ran;
  assert.deepEqual(
    audit.changes[0].actions.map(({ action }) => action),
    ["PRODUCT_ADD", "STATUS_CHANGE"],
  );
  assert.match(audit.changes[0].internal_note, /duena@tienda\.cu/);
  assert.deepEqual(update.products, [{ id: "p", status: "draft" }]);

  const draft = [{ id: "p", status: "draft", metadata: {}, variants: [] }];
  await applyLifecycle(fixture({ data: { product: draft } }).scope, actor, "p", "hide");
  assert.deepEqual(ran, []);
});

test("archiving dates the draft and recovering removes the date", async () => {
  await applyLifecycle(fixture().scope, actor, "p", "archive");
  const archived = ran.at(-1)[1].products[0].metadata.agestyles_archived_at;
  assert.ok(Date.parse(archived));
  const product = [
    { id: "p", status: "draft", metadata: { agestyles_archived_at: archived }, variants: [] },
  ];
  await applyLifecycle(fixture({ data: { product } }).scope, actor, "p", "unarchive");
  assert.deepEqual(ran.at(-1)[1].products[0], {
    id: "p",
    status: "draft",
    metadata: { agestyles_archived_at: "" },
  });
});
