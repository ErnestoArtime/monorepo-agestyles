import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { POST } = await import("../src/api/vendor/agestyles/inventory-page-lab/v1/route.ts");
const env = {
  AGESTYLES_CI_DISPOSABLE: "true",
  AGESTYLES_INVENTORY_PAGE_LAB: "true",
  EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
  DATABASE_URL: "postgres://test@127.0.0.1:15472/agestyles_mercur_lab",
};
const offer = (i, v) => [
  i,
  "o" + v,
  "p",
  v,
  "sku" + v,
  "1",
  1,
  "p",
  "p",
  "M",
  "code" + v,
  "Product",
  "published",
];
const wire = {
  format: "tuple-v1",
  itemCount: 2,
  levelCount: 2,
  issues: 0,
  activityLoaded: false,
  items: [
    ["i1", "001"],
    ["i2", "002"],
  ],
  warehouses: [["w", "Almacén"]],
  levels: [
    ["i1", "w", "2", "0"],
    ["i2", "w", "1", "0"],
  ],
  offered: [offer("i1", "v1"), offer("i2", "v2")],
  native: [],
  products: [["p", "Product", "published", [], [], "photo"]],
  prices: [["ov1", "price", "0", "usd", null, null, []]],
  activity: [],
};
function fixture({
  outage = false,
  rights = { inventory_items: "view", products: "view", offers: "view" },
} = {}) {
  let source = structuredClone(wire),
    queries = 0;
  const seller = {
    listSellerMembers: async (filters) => [{ id: "l", seller_id: "s", member_id: "m" }],
  };
  const db = {
    transaction: async (fn) =>
      fn({
        raw: async (sql) => {
          if (sql.startsWith("SET")) return { rows: [] };
          queries++;
          if (sql.startsWith("select id,thumbnail"))
            return { rows: [{ id: "p", thumbnail: null }] };
          const price = sql.includes("offer_offer_pricing_price");
          if (outage && price) throw Error("private backend SQL detail");
          let copy = structuredClone(source);
          if (!price) {
            copy.prices = [];
            copy.offered = copy.offered.map((row) => {
              row[4] = null;
              return row;
            });
          }
          return { rows: [{ result: copy }] };
        },
      }),
  };
  const scope = { resolve: (key) => (key === "seller" ? seller : db) };
  const req = {
    auth_context: { actor_type: "member", actor_id: "m" },
    seller_context: { seller_id: "s" },
    permissions_enforced: true,
    permissions: rights,
    scope,
  };
  return {
    get queries() {
      return queries;
    },
    mutate() {
      source.prices[0][2] = "1";
    },
    async call(body) {
      let status = 200,
        payload,
        cache;
      const res = {
        setHeader(k, v) {
          if (k === "Cache-Control") cache = v;
        },
        status(n) {
          status = n;
          return this;
        },
        json(data) {
          payload = data;
          return this;
        },
      };
      await POST({ ...req, body }, res);
      return { status, payload, cache };
    },
  };
}
test("disabled route default404 without reading DB", async () => {
  delete process.env.AGESTYLES_INVENTORY_PAGE_LAB;
  const f = fixture();
  const out = await f.call({ priceMode: "full" });
  assert.equal(out.status, 404);
  assert.equal(f.queries, 0);
});
test("price outage returns no rows or blanks; explicit stock-only new revision/export", async () => {
  Object.assign(process.env, env);
  const f = fixture({ outage: true });
  const full = await f.call({ priceMode: "full", filters: { min: "0" } });
  assert.equal(full.status, 503);
  assert.equal(full.payload.priceSource, "unavailable");
  assert(!("page" in full.payload) && !("export" in full.payload));
  assert.doesNotMatch(JSON.stringify(full.payload), /SQL detail/);
  const stock = await f.call({ priceMode: "stock-only" });
  assert.equal(stock.status, 200);
  assert.equal(stock.payload.priceSource, "not-requested");
  assert(stock.payload.page.groups.flatMap((g) => g.rows).every((r) => !("price" in r.fact)));
  const exp = await f.call({
    priceMode: "stock-only",
    operation: "export",
    revision: stock.payload.revision,
  });
  assert.equal(exp.status, 200);
  assert.equal(exp.payload.export.mode, "stock-only");
  assert.equal(exp.payload.export.pricesIncluded, false);
  assert.equal(exp.payload.export.rows.length, 2);
  const invalid = await f.call({ priceMode: "stock-only", filters: { min: "0" } });
  assert.equal(invalid.status, 403);
});
test("verified zero distinct from absence; global export stale after mutation", async () => {
  Object.assign(process.env, env);
  const f = fixture();
  const out = await f.call({ priceMode: "full", limit: 1 });
  assert.equal(out.status, 200);
  assert.equal(out.cache, "private, no-store");
  const rows = out.payload.page.groups[0].rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].fact.price, 0);
  assert.equal(rows[0].priceState, "known");
  assert.equal(rows[1].fact.price, null);
  assert.equal(rows[1].priceState, "verified-absence");
  const token = out.payload.revision;
  const exp = await f.call({ priceMode: "full", limit: 1, operation: "export", revision: token });
  assert.equal(exp.status, 200);
  assert.equal(exp.payload.export.rows.length, 2);
  f.mutate();
  const stale = await f.call({ priceMode: "full", limit: 1, operation: "export", revision: token });
  assert.equal(stale.status, 409);
  assert(!("export" in stale.payload));
});
