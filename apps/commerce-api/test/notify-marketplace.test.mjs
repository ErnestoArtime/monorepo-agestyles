import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const sent = [];
globalThis.__marketplaceNotices = sent;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "../lib/notifications")
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(`
          export const notifyAdmins = async (_scope, input) => globalThis.__marketplaceNotices.push(input);
          export const notifySellerMembers = async () => {};
          export const queryGraph = (scope) => scope;
          export const sellerName = async () => "Belleza";
          export const withNotificationRetries = (_name, run) => run;`)}`,
      };
    return next(specifier, context);
  },
});
const { default: notify } = await import("../src/subscribers/notify-marketplace.ts");

const announce = async (status) => {
  sent.length = 0;
  const rows = {
    product_change: [{ id: "prodch_1", product_id: "prod_1", status }],
    product: [{ id: "prod_1", title: "Gorra" }],
    product_seller: [{ seller_id: "sel_1" }],
  };
  await notify({
    event: { name: "product-change.created", data: { id: "prodch_1" } },
    container: {
      graph: async ({ entity, filters }) => ({
        data: rows[entity].filter((row) => !filters.status || row.status === filters.status),
      }),
    },
  });
  return sent.map(({ event_code, params }) => [event_code, params.product]);
};

test("only a change that waits for a decision is announced as one to review", async () => {
  assert.deepEqual(await announce("pending"), [["admin_product_review", "Gorra"]]);
  // It applied itself, or AgeStyles decided before the notice went out.
  assert.deepEqual(await announce("confirmed"), []);
  assert.deepEqual(await announce("canceled"), []);
});
