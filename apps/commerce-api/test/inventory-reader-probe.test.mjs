import assert from "node:assert/strict";
import test from "node:test";
import { SellerRole } from "@mercurjs/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";
const { default: verify } = await import("../src/scripts/verify-inventory-reader.ts");
test("inventory Graph gate cleans temporary memberships including after /me failure", async (t) => {
  const environment = {
    AGESTYLES_CI_DISPOSABLE: "true",
    AGESTYLES_INVENTORY_SQL_PROBE: "false",
    DATABASE_URL: "postgres://placeholder@127.0.0.1:15472/agestyles_mercur_lab",
    EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
    AGESTYLES_LAB_SEEDED_PASSWORD: "fixture-password",
  };
  const previous = Object.fromEntries(Object.keys(environment).map((k) => [k, process.env[k]]));
  Object.assign(process.env, environment);
  t.after(() => {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const originalFetch = global.fetch,
    originalLog = console.log,
    evidence = [];
  t.after(() => {
    global.fetch = originalFetch;
    console.log = originalLog;
  });
  console.log = (line) => evidence.push(line);
  const shops = ["a", "b"],
    members = [
      { id: "m-a", email: "seller@mercur.dev" },
      { id: "m-b", email: "kickz@mercur.dev" },
    ],
    links = shops.map((s) => ({
      id: "membership-" + s,
      seller_id: s,
      member_id: "m-" + s,
      role: "owner",
    }));
  const stores = shops.map((s, i) => ({
    id: s,
    handle: "agestyles-lab-" + s + "2",
    metadata: { agestyles_lab_fixture: "multi-store-v1" },
  }));
  const items = shops.flatMap((s) =>
    [0, 1].map((n) => ({
      id: "i-" + s + n,
      sku:
        s === "a"
          ? n === 0
            ? "AGESTYLES-LAB-A2-COMMON-01"
            : "AGESTYLES-LAB-A2-RESTOCK-01"
          : n === 0
            ? "AGESTYLES-LAB-B2-COMMON-01"
            : "AGESTYLES-LAB-B2-COMMON-02",
      variants: [{ id: "v-" + s + n, title: "M", product: { id: "p-" + s + n } }],
      location_levels: [
        {
          location_id: "w-" + s,
          stocked_quantity: s === "a" && n === 1 ? 0 : 25,
          reserved_quantity: 0,
        },
      ],
    })),
  );
  const products = shops.flatMap((s) =>
    [0, 1].map((n) => ({
      id: "p-" + s + n,
      title: "Product " + s + n,
      status: "published",
      thumbnail: "/photo-" + s + n + ".webp",
      variants: [{ id: "v-" + s + n, title: "M" }],
    })),
  );
  const offers = items.map((i) => ({
    id: "o-" + i.id,
    seller_id: i.id[2],
    product_id: i.variants[0].product.id,
    variant_id: i.variants[0].id,
    sku: i.sku,
    prices: [{ amount: 49, currency_code: "eur" }],
    inventory_item_link: { inventory_item_id: i.id, required_quantity: 1 },
  }));
  for (const item of items) item.variants = [];
  const sources = {
    seller: stores,
    member: members,
    inventory_item_seller: items.map((i) => ({ seller_id: i.id[2], inventory_item_id: i.id })),
    stock_location_seller: shops.map((s) => ({ seller_id: s, stock_location_id: "w-" + s })),
    inventory_item: items,
    stock_location: shops.map((s) => ({ id: "w-" + s, name: "Warehouse " + s })),
    product_seller: [],
    product_variant: products.flatMap((p) => p.variants.map((v) => ({ ...v, product_id: p.id }))),
    product_change_action: [],
    product: products,
    offer: offers,
  };
  const rights = {
    owner: { inventory_items: "manage", products: "manage", offers: "manage" },
    [SellerRole.INVENTORY_MANAGEMENT]: { inventory_items: "edit" },
    [SellerRole.SUPPORT]: { inventory_items: "view", products: "view", offers: "view" },
    [SellerRole.ACCOUNTING]: { products: "view", offers: "view" },
  };
  const invites = new Map();
  let next = 0,
    cleanup = 0;
  const native = {
    async graph({ entity, filters = {}, pagination }) {
      const source = sources[entity];
      assert.ok(source, entity);
      const all = source.filter((row) =>
        Object.entries(filters).every(([k, v]) =>
          typeof v === "object" && !Array.isArray(v)
            ? true
            : Array.isArray(v)
              ? v.includes(row[k])
              : row[k] === v,
        ),
      );
      return {
        data: all.slice(
          pagination?.skip ?? 0,
          (pagination?.skip ?? 0) + (pagination?.take ?? 1000),
        ),
        metadata: { count: all.length, skip: pagination?.skip ?? 0 },
      };
    },
  };
  const seller = {
    async listSellerMembers(f) {
      return links.filter((row) => Object.entries(f).every(([k, v]) => row[k] === v));
    },
  };
  let failSupport = false;
  global.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    assert.equal(u.hostname, "127.0.0.1");
    const p = u.pathname,
      headers = opt.headers ?? {},
      body = opt.body ? JSON.parse(opt.body) : {};
    const json = (status, value) => new Response(JSON.stringify(value), { status });
    if (p === "/auth/member/emailpass/register") {
      members.push({ id: "m-" + ++next, email: body.email });
      return json(200, { token: body.email });
    }
    if (p === "/auth/member/emailpass") return json(200, { token: body.email });
    const email = headers.authorization?.slice(7),
      member = members.find((m) => m.email === email),
      shop = headers["x-seller-id"];
    if (p.endsWith("/members/invites/accept")) {
      const invite = invites.get(body.invite_token);
      links.push({
        id: "membership-new-" + next,
        seller_id: invite.seller,
        member_id: member.id,
        role: invite.role,
      });
      return json(200, {});
    }
    if (p === "/vendor/members/me") {
      const l = links.find((x) => x.member_id === member.id && x.seller_id === shop);
      if (failSupport && l.role === SellerRole.SUPPORT) return json(500, {});
      return json(200, { seller_member: { id: l.id, permissions: rights[l.role] } });
    }
    if (p.startsWith("/vendor/products/")) {
      const product = products.find((row) => row.id === p.split("/").at(-1));
      if (!product || !offers.some((o) => o.seller_id === shop && o.product_id === product.id))
        return json(403, {});
      return json(200, { product });
    }
    if (p === "/vendor/inventory-items") {
      let data = items.filter((i) => i.id[2] === shop);
      return json(200, { count: data.length, inventory_items: data });
    }
    if (p === "/vendor/stock-locations")
      return json(200, { stock_locations: [{ id: "w-" + shop, name: "Warehouse " + shop }] });
    if (/\/members$/.test(p) && opt.method === "POST") {
      const token = "invite-" + invites.size;
      invites.set(token, { seller: shop, role: body.role_id });
      return json(201, { member_invite: { token } });
    }
    if (/\/members\//.test(p) && opt.method === "DELETE") {
      const idx = links.findIndex((x) => x.id === p.split("/").at(-1));
      assert(idx >= 0);
      links.splice(idx, 1);
      cleanup++;
      return json(200, {});
    }
    throw Error("unknown path " + p);
  };
  await verify({ container: { resolve: (k) => (k === "seller" ? seller : native) } });
  assert.equal(cleanup, 3);
  assert.equal(links.length, 2);
  failSupport = true;
  await assert.rejects(
    verify({ container: { resolve: (k) => (k === "seller" ? seller : native) } }),
  );
  assert.equal(cleanup, 5);
  assert.equal(links.length, 2);
  assert(
    evidence.every(
      (line) =>
        line.startsWith("AGESTYLES_INVENTORY_READER_EVIDENCE ") &&
        !line.includes("mercur.dev") &&
        !line.includes("membership-new"),
    ),
  );
  // Explicit one-shot optional probe: unsupported schema is not falsely green and no SQL data
  // query is constructed. Normal runs above did not resolve PG at all.
  process.env.AGESTYLES_INVENTORY_SQL_PROBE = "true";
  failSupport = false;
  const sqlCalls = [];
  const sqlDb = {
    async transaction(work) {
      return work({
        async raw(sql) {
          sqlCalls.push(sql);
          if (sql.includes("information_schema.columns")) return { rows: [] };
          return { rows: [] };
        },
      });
    },
  };
  await assert.rejects(
    verify({
      container: {
        resolve(k) {
          return k === "seller"
            ? seller
            : k === ContainerRegistrationKeys.PG_CONNECTION
              ? sqlDb
              : native;
        },
      },
    }),
  );
  assert.equal(cleanup, 5);
  assert.equal(links.length, 2);
  assert(sqlCalls.some((s) => s.includes("information_schema.columns")));
  assert(!sqlCalls.some((s) => s.includes("own_item_links")));
  const sqlLine = evidence.find((line) => line.startsWith("AGESTYLES_INVENTORY_SQL_EVIDENCE "));
  assert(sqlLine);
  const report = JSON.parse(sqlLine.slice("AGESTYLES_INVENTORY_SQL_EVIDENCE ".length));
  assert(
    report.reports.some(
      (r) => r.capability === "negative" && r.partialReason === "unverified-schema",
    ),
  );
  assert.equal(report.cleanupFailures, 0);
});

test("probe refuses non-disposable environment before touching the container", async (t) => {
  const prev = process.env.AGESTYLES_CI_DISPOSABLE;
  delete process.env.AGESTYLES_CI_DISPOSABLE;
  t.after(() => {
    if (prev !== undefined) process.env.AGESTYLES_CI_DISPOSABLE = prev;
  });
  await assert.rejects(
    verify({
      container: {
        resolve() {
          throw new Error("container must not be accessed");
        },
      },
    }),
    { name: "AssertionError" },
  );
});
