import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";

const hooks = registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier.endsWith("/lib/order-tracking") ? specifier + ".ts" : specifier, context),
});
const { GET } = await import("../src/api/store/orders/[id]/tracking/route.ts");
const { GET: statuses } = await import("../src/api/store/agestyles/order-status/route.ts");
hooks.deregister();

const order = {
  id: "order_buyer_1",
  items: [{ id: "line_1", title: "Camisa AgeStyles", quantity: 1 }],
  fulfillments: [
    {
      id: "fulfillment_1",
      shipped_at: "2026-11-17T10:00:00.000Z",
      items: [{ line_item_id: "line_1", quantity: 1 }],
      labels: [
        {
          tracking_number: "SAFE-TRACKING-1",
          tracking_url: "https://tracking.example/SAFE-TRACKING-1",
        },
      ],
    },
  ],
};

const graphCalls = [];
const query = {
  async graph(input) {
    graphCalls.push(input);
    return {
      data: input.filters.customer_id === "cus_owner" ? [order] : [],
    };
  },
};

function makeRequest(actorId) {
  return {
    auth_context: actorId ? { actor_id: actorId } : undefined,
    params: { id: order.id },
    scope: {
      resolve(key) {
        assert.equal(key, ContainerRegistrationKeys.QUERY);
        return query;
      },
    },
  };
}

function makeResponse() {
  return {
    body: undefined,
    json(body) {
      this.body = body;
      return body;
    },
  };
}

// Anonymous requests stop before resolving or querying the data layer.
const queryCountBeforeAnonymous = graphCalls.length;
await assert.rejects(
  () => GET(makeRequest(undefined), makeResponse()),
  (error) => error instanceof MedusaError && error.type === MedusaError.Types.UNAUTHORIZED,
);
assert.equal(graphCalls.length, queryCountBeforeAnonymous);

// An order owned by another customer is indistinguishable from an unknown id.
await assert.rejects(
  () => GET(makeRequest("cus_other"), makeResponse()),
  (error) => {
    assert.ok(error instanceof MedusaError);
    assert.equal(error.type, MedusaError.Types.NOT_FOUND);
    assert.equal(error.message.includes("SAFE-TRACKING-1"), false);
    return true;
  },
);
assert.deepEqual(graphCalls.at(-1).filters, {
  id: order.id,
  is_draft_order: false,
  customer_id: "cus_other",
});

// An owner receives only the line-level tracking projection of their order.
const response = makeResponse();
await GET(makeRequest("cus_owner"), response);
assert.deepEqual(graphCalls.at(-1).filters, {
  id: order.id,
  is_draft_order: false,
  customer_id: "cus_owner",
});
assert.deepEqual(response.body, {
  pickup: false,
  tracking: {
    order_id: order.id,
    status: "shipped",
    lines: [
      {
        line_item_id: "line_1",
        title: "Camisa AgeStyles",
        quantity: 1,
        preparing_quantity: 0,
        ready_quantity: 0,
        shipped_quantity: 1,
        delivered_quantity: 0,
        status: "shipped",
        shipments: [
          {
            fulfillment_id: "fulfillment_1",
            quantity: 1,
            shipped_at: "2026-11-17T10:00:00.000Z",
            delivered_at: null,
            tracking: [
              {
                tracking_number: "SAFE-TRACKING-1",
                tracking_url: "https://tracking.example/SAFE-TRACKING-1",
              },
            ],
          },
        ],
      },
    ],
  },
});

console.log("PASS: tracking route enforces authentication and customer ownership");

// The history asks for several at once: only the customer's own come back, and never unlisted ids.
const statusRequest = (actorId, ids) => ({ ...makeRequest(actorId), query: { ids } });
const listed = makeResponse();
await statuses(statusRequest("cus_owner", order.id), listed);
assert.deepEqual(listed.body, { orders: [{ id: order.id, status: "shipped" }] });
const foreign = makeResponse();
await statuses(statusRequest("cus_other", order.id), foreign);
assert.deepEqual(foreign.body, { orders: [] });
for (const ids of ["", "og_1", `${order.id},cus_1`])
  await assert.rejects(
    () => statuses(statusRequest("cus_owner", ids), makeResponse()),
    /no válidos/,
  );
await assert.rejects(() => statuses(statusRequest(undefined, order.id), makeResponse()));
