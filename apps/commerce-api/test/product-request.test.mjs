import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Modules } from "@medusajs/framework/utils";

const canceled = (globalThis.__canceled = []);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@mercurjs/core/workflows")
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(
          "export const cancelProductChangeWorkflow=()=>({run:async({input})=>{globalThis.__canceled.push(input)}});export const updateProductAttributesOnProductWorkflow=()=>({run:async()=>{}});",
        )}`,
      };
    if (specifier.startsWith("./") && context.parentURL?.includes("/src/lib/"))
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { requestedOptions, withdrawRequest } = await import("../src/lib/product-request.ts");
hooks.deregister();

test("the store takes back only its own request, and only while it waits", async () => {
  let status = "pending";
  const asked = [];
  const scope = {
    resolve: (key) =>
      key === Modules.LOCKING
        ? {
            execute: async (name, run) => {
              asked.push(name);
              return run();
            },
          }
        : {
            graph: async ({ entity, filters }) => {
              if (entity !== "product_change") return { data: [] };
              if (!filters.id) assert.equal(filters.created_by, "shop");
              return { data: filters.id || status === "pending" ? [{ id: "c", status }] : [] };
            },
          },
  };
  assert.equal(await withdrawRequest(scope, "shop", "me", "p"), true);
  assert.deepEqual(canceled, [{ id: "c", canceled_by: "me" }]);
  // The same key as whoever approves it.
  assert.deepEqual(asked, ["agestyles-product-change:c"]);
  status = "confirmed";
  assert.equal(await withdrawRequest(scope, "shop", "me", "p"), false);
  assert.equal(canceled.length, 1);
});

test("the sizes a request brought are known, to take them out again", () => {
  const options = requestedOptions([
    { action: "VARIANT_ADD", details: { variant: { options: { Talla: "L" } } } },
    { action: "VARIANT_UPDATE", details: { fields: { options: { Talla: "XL" } } } },
    { action: "VARIANT_UPDATE", details: { fields: { sku: "A" } } },
    { action: "UPDATE", details: { field: "title" } },
  ]).map((row) => row.options[0].value);
  assert.deepEqual(options, ["L", "XL"]);
});
