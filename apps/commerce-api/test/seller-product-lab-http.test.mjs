import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import "./fixtures/relative-ts.mjs";
// Actual guard/parser, no commerce service reads during these tests. The stubs throw if invoked.
const stopped = "export const stop=()=>{throw Error('Unexpected backing service read')};";
registerHooks({
  resolve(specifier, context, next) {
    const stubs = {
      "./store-membership": stopped + "export const teams=stop;",
      "./offer-discounts": stopped + "export const readDiscounts=stop;",
      "./product-sale": stopped + "export const storeOffers=stop;",
      "@medusajs/framework/utils":
        "export const ContainerRegistrationKeys={QUERY:'query',PG_CONNECTION:'db'};",
    };
    if (
      context.parentURL?.endsWith("seller-product-lab-reader.ts") &&
      Object.hasOwn(stubs, specifier)
    )
      return {
        url: "data:text/javascript," + encodeURIComponent(stubs[specifier]),
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const { productLabEnabled, authorizeLabProduct, LabProductError } =
  await import("../src/lib/seller-product-lab-reader.ts");
const { parseLabProductRequest, labProductHttp, labProductFailure } =
  await import("../src/lib/seller-product-lab-http.ts");
const { ProductReadSessionError } = await import("../src/lib/seller-product-read-session.ts");
const enabled = {
  AGESTYLES_PRODUCT_LAB_HTTP: "true",
  AGESTYLES_CI_DISPOSABLE: "true",
  AGESTYLES_PRODUCT_DIRECT_PROBE: "true",
  AGESTYLES_PRODUCT_COMPACT_PROBE: "true",
  EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
  DATABASE_URL: "postgres://test:test@127.0.0.1:15472/agestyles_mercur_lab",
};
const valid = {
  auth_context: { actor_id: "m" },
  seller_context: { seller_id: "s" },
  permissions_enforced: true,
  permissions: { products: "view", offers: "edit", inventory_items: "manage" },
};
const status = (n) => (error) => error instanceof LabProductError && error.status === n;
test("lab guard default off; every flag, exact protocol/API host/DB host/port/name required", () => {
  assert.equal(productLabEnabled({}), false);
  assert.equal(productLabEnabled(enabled), true);
  for (const key of Object.keys(enabled))
    assert.equal(productLabEnabled({ ...enabled, [key]: undefined }), false, key);
  for (const url of [
    "postgres://test@host:15472/agestyles_mercur_lab",
    "postgres://test@127.0.0.1:5432/agestyles_mercur_lab",
    "postgres://test@127.0.0.1:15472/production",
    "https://127.0.0.1:15472/agestyles_mercur_lab",
  ])
    assert.equal(productLabEnabled({ ...enabled, DATABASE_URL: url }), false);
});
test("membership claims must come from enforced vendor context, never from query/body", () => {
  assert.deepEqual(authorizeLabProduct(valid), {
    sellerId: "s",
    memberId: "m",
    products: "view",
    offers: "edit",
    inventory: "manage",
    permissionsEnforced: true,
  });
  assert.throws(() => authorizeLabProduct({ ...valid, auth_context: {} }), status(401));
  for (const key of Object.keys(valid.permissions))
    assert.throws(
      () => authorizeLabProduct({ ...valid, permissions: { ...valid.permissions, [key]: "none" } }),
      status(403),
    );
  assert.throws(() => authorizeLabProduct({ ...valid, permissions_enforced: false }), status(403));
});
const version = "a".repeat(64);
test("strict version and query input, explicit region, no scope injection, bounded page", () => {
  assert.deepEqual(
    parseLabProductRequest("page", { region_id: "reg_a", offset: "4", limit: "4", version }),
    {
      regionId: "reg_a",
      version,
      query: { offset: "4", limit: "4" },
      selected: undefined,
      wholeCatalogue: false,
    },
  );
  assert.throws(
    () => parseLabProductRequest("page", { region_id: "reg_a", offset: "4" }),
    status(409),
  );
  assert.throws(
    () => parseLabProductRequest("page", { region_id: "reg_a", version: "incorrect" }),
    status(400),
  );
  assert.throws(() => parseLabProductRequest("page", { region_id: ["a", "b"] }), status(400));
  for (const extra of [{ seller_id: "s" }, { limit: "41" }, { q: ["a"] }, { offset: "-1" }])
    assert.throws(() => parseLabProductRequest("page", { region_id: "reg_a", ...extra }));
});
test("export selector disallows duplicate/unknown mode and pagination", () => {
  const base = { region_id: "reg_a", version };
  assert.deepEqual(
    parseLabProductRequest("export", { ...base, selection: { mode: "selected", ids: ["p"] } })
      .selected,
    ["p"],
  );
  assert.equal(
    parseLabProductRequest("export", { ...base, selection: { mode: "catalogue" } }).wholeCatalogue,
    true,
  );
  for (const selection of [
    { mode: "selected", ids: [] },
    { mode: "selected", ids: ["p", "p"] },
    { mode: "filtered", ids: [] },
    { mode: "other" },
  ])
    assert.throws(() => parseLabProductRequest("export", { ...base, selection }), status(400));
  assert.throws(
    () =>
      parseLabProductRequest("export", {
        ...base,
        query: { limit: "1" },
        selection: { mode: "filtered" },
      }),
    status(400),
  );
  assert.throws(
    () =>
      parseLabProductRequest("export", {
        ...base,
        query: { status: "draft" },
        selection: { mode: "catalogue" },
      }),
    status(400),
  );
});
test("unavailable and mixed roles get no-store with no page and never hit backing service", async () => {
  const snapshot = {};
  for (const k of Object.keys(enabled)) {
    snapshot[k] = process.env[k];
    delete process.env[k];
  }
  const response = () => ({
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(v) {
      this.statusCode = v;
      return this;
    },
    json(v) {
      this.data = v;
      return this;
    },
  });
  try {
    let res = response();
    await labProductHttp(valid, res, "page");
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.data, { code: "not-found" });
    assert.equal(res.headers["Cache-Control"], "no-store");
    Object.assign(process.env, enabled);
    res = response();
    await labProductHttp(
      { ...valid, permissions: { products: "view", offers: "none", inventory_items: "view" } },
      res,
      "page",
    );
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.data, { code: "full-commercial-permissions-required" });
    assert.equal(res.headers["Cache-Control"], "no-store");
  } finally {
    for (const [k, v] of Object.entries(snapshot)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
test("stale maps to 409 and unknown errors omit internal details", () => {
  assert.deepEqual(labProductFailure(new ProductReadSessionError("stale")), {
    status: 409,
    code: "stale",
  });
  assert.deepEqual(labProductFailure(Error("private fields")), {
    status: 503,
    code: "source-unavailable",
  });
});
