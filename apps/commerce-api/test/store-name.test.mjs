import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

const hooks = registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "@mercurjs/core/workflows"
      ? {
          shortCircuit: true,
          url: "data:text/javascript,export const updateSellersWorkflow=scope=>scope.update",
        }
      : next(specifier, context),
});
const { parseStoreName, profileOnly, renameStore } = await import("../src/lib/store-name.ts");
hooks.deregister();

function fixture() {
  const sellers = [
    { id: "sel_1", name: "Bodga Ana" },
    { id: "sel_2", name: "Moda Malecón" },
  ];
  const notices = [];
  const services = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters = {} }) => ({
        data:
          entity === "user"
            ? [{ id: "user_1" }]
            : sellers.filter(({ id, name }) =>
                filters.id
                  ? id === filters.id
                  : name.toLowerCase() === filters.name.$ilike.toLowerCase(),
              ),
      }),
    },
    [Modules.LOCKING]: { execute: (_key, run) => run() },
    agestylesNotifications: { notify: async (notice) => notices.push(notice) },
  };
  return {
    sellers,
    notices,
    scope: {
      resolve: (key) => services[key],
      update: {
        run: async ({ input }) =>
          Object.assign(
            sellers.find(({ id }) => id === input.selector.id),
            input.update,
          ),
      },
    },
  };
}

test("the store changes its name once and the administration is told", async () => {
  const { scope, sellers, notices } = fixture();
  assert.equal(await renameStore(scope, "sel_1", "  Bodega   Ana "), "Bodega Ana");
  assert.equal(await renameStore(scope, "sel_1", "Bodega Ana"), "Bodega Ana");
  assert.equal(sellers[0].name, "Bodega Ana");
  assert.equal(notices.length, 1);
  assert.deepEqual(notices[0].params, { store: "Bodega Ana", before: "Bodga Ana" });
  // Only the capitals of its own name.
  assert.equal(await renameStore(scope, "sel_1", "BODEGA ANA"), "BODEGA ANA");
});

test("a name somebody has, or that says nothing, is refused", async () => {
  const { scope, sellers } = fixture();
  await assert.rejects(renameStore(scope, "sel_1", "moda malecón"), {
    type: "invalid_data",
    message: /Ya hay una tienda/,
  });
  scope.update.run = async () => {
    throw new Error("Seller with name: X, already exists.");
  };
  await assert.rejects(renameStore(scope, "sel_1", "Otra"), /Ya hay una tienda/);
  assert.equal(sellers[0].name, "Bodga Ana");
  await assert.rejects(renameStore(scope, "sel_404", "Otra"), { type: "not_found" });
  for (const wrong of [undefined, "", "A", "···", "a".repeat(101), 7])
    assert.throws(() => parseStoreName(wrong), { type: "invalid_data" });
});

test("the profile route cannot change the name, the address or the metadata", () => {
  const refused = (body) => {
    let error;
    profileOnly({ body }, null, (cause) => (error = cause));
    return Boolean(error);
  };
  assert.equal(refused({ description: "Dulces", logo: null, banner: null }), false);
  for (const body of [{ name: "X" }, { handle: "x" }, { metadata: {} }, { closed_to: null }])
    assert.equal(refused(body), true);
});
