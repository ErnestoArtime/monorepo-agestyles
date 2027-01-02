import assert from "node:assert/strict";
import test from "node:test";
import { probeSeller, validateEnvironment } from "./seller-auth-probe.mjs";

const key = "pk_fake";
const password = "synthetic-password";
const direct = "http://127.0.0.1:19081";
const gateway = "http://127.0.0.1:19183/negocio";

function fixture({ failStage } = {}) {
  return async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/negocio/, "");
    const headers = {
      "content-type": "application/json",
      "access-control-allow-origin": "http://127.0.0.1:18085",
    };
    if (init.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    let body;
    let status = 200;
    if (path === "/store/sellers")
      body = { sellers: [{ id: "foreign", name: "Kickz Corner" }] };
    else if (path === "/auth/member/emailpass") {
      assert.equal(JSON.parse(init.body).password, password);
      body = { token: "sensitive-synthetic-token" };
    } else {
      assert.equal(
        init.headers.authorization,
        "Bearer sensitive-synthetic-token",
      );
      if (path === "/vendor/sellers")
        body = {
          seller_members: [{ seller: { id: "mine", name: "Sole Society" } }],
        };
      else if (path === "/vendor/sellers/select") body = {};
      else if (path === "/vendor/members/me")
        body = {
          seller_member: { is_owner: true, permissions: { members: "manage" } },
        };
      else if (path === "/vendor/products")
        body = { products: [{ id: "test" }] };
      else if (path === "/vendor/inventory-items") {
        assert.equal(init.headers["x-seller-id"], "foreign");
        status = 403;
        body = {};
      } else throw Error("unexpected fixture");
    }
    if (failStage === path) {
      body = { message: "sensitive-synthetic-token" };
      status = 500;
    }
    return new Response(JSON.stringify(body), { status, headers });
  };
}

test("requires explicit disposable lab and refuses external URL", async () => {
  assert.throws(() => validateEnvironment({}));
  assert.doesNotThrow(() =>
    validateEnvironment({
      AGESTYLES_CI_DISPOSABLE: "true",
      EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY: key,
      AGESTYLES_LAB_SEEDED_PASSWORD: password,
    }),
  );
  await assert.rejects(() =>
    probeSeller("https://negocio.eav-labs.com", {
      password,
      key,
      fetcher: fixture(),
    }),
  );
});

test("checks owner, products, foreign denial and real gateway preflights without exposing token", async () => {
  const report = [];
  const d = await probeSeller(direct, {
    password,
    key,
    fetcher: fixture(),
    report,
  });
  const g = await probeSeller(gateway, {
    password,
    key,
    otherSellerId: d.otherSellerId,
    fetcher: fixture(),
    report,
  });
  assert.equal(d.productCount, g.productCount);
  assert.equal(report.filter((row) => row.status === 204).length, 4);
  assert.equal(report.filter((row) => row.status === 403).length, 2);
  assert(!JSON.stringify(report).includes("sensitive-synthetic-token"));
  assert(!JSON.stringify(report).includes(password));
});

test("failed response exposes only stage/status/timing", async () => {
  const report = [];
  await assert.rejects(
    () =>
      probeSeller(direct, {
        password,
        key,
        fetcher: fixture({ failStage: "/vendor/products" }),
        report,
      }),
    /unexpected HTTP status: 500/,
  );
  assert.equal(report.at(-1).stage, "direct/products");
  assert.equal(report.at(-1).status, 500);
  assert(!JSON.stringify(report).includes("sensitive-synthetic-token"));
});
