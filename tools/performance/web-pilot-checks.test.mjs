import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkSellerProducts,
  fulfillSyntheticReleaseMetadata,
  syntheticReleaseMetadata,
  classifyProductRoute,
  recordBlocked,
} from "./web-pilot-checks.mjs";

const origin = "http://127.0.0.1:18085";
function fixture({
  path = "/products",
  status = 200,
  title = "Synthetic fixture",
  blocked = [],
} = {}) {
  const stages = [];
  const evidence = {};
  let captured = false;
  const page = {
    goto: async () => ({
      status: () => status,
      ok: () => status >= 200 && status < 300,
    }),
    url: () => origin + path,
  };
  const step = async (name, work) => {
    stages.push(name);
    return work();
  };
  const run = () =>
    checkSellerProducts({
      expectedOrigin: origin,
      page,
      titleVisible: async () => title,
      step,
      blocked,
      evidence,
      capture: async () => {
        captured = true;
      },
    });
  return { stages, evidence, run, captured: () => captured };
}
test("all checks remain required and successful capture is last", async () => {
  const f = fixture();
  assert.equal(await f.run(), "Synthetic fixture");
  assert.deepEqual(f.stages, [
    "seller-products-navigation",
    "seller-products-seed-visible",
    "seller-products-path",
    "seller-products-egress",
    "seller-products-capture",
  ]);
  assert.equal(f.captured(), true);
  assert.deepEqual(f.evidence, {
    navigationStatus: 200,
    seedTitleVisible: true,
    route: { expectedOrigin: true, pathClass: "/products" },
    blockedCount: 0,
  });
});
test("navigation failures preserve status and never capture", async () => {
  const f = fixture({ status: 404 });
  await assert.rejects(f.run(), /Product navigation not successful/);
  assert.deepEqual(f.stages, ["seller-products-navigation"]);
  assert.equal(f.evidence.navigationStatus, 404);
  assert.equal(f.captured(), false);
});
test("missing synthetic title cannot pass readiness", async () => {
  const f = fixture({ title: "" });
  await assert.rejects(f.run(), /Synthetic product not visible/);
  assert.equal(f.evidence.seedTitleVisible, false);
  assert.equal(f.captured(), false);
});
test("trailing slash reported but not accepted without deliberate verification", async () => {
  const f = fixture({ path: "/products/?private=redact" });
  await assert.rejects(f.run(), /Unexpected product path/);
  assert.deepEqual(f.evidence.route, {
    expectedOrigin: true,
    pathClass: "/products/",
  });
  assert.equal(f.captured(), false);
});
test("blocked requests remain failed and preserve origin only", async () => {
  const blocked = [];
  recordBlocked(
    blocked,
    "https://user:pass@example.test/private/path?secret=hidden#private",
    "http",
    "seller-submit",
  );
  recordBlocked(
    blocked,
    "wss://example.test/ws?token=hidden",
    "websocket",
    "seller-products-seed-visible",
  );
  recordBlocked(blocked, "not a URL private", "http", "seller-submit");
  assert.deepEqual(blocked, [
    { origin: "https://example.test", kind: "http", stage: "seller-submit" },
    {
      origin: "wss://example.test",
      kind: "websocket",
      stage: "seller-products-seed-visible",
    },
    { origin: "unparsed", kind: "http", stage: "seller-submit" },
  ]);
  const f = fixture({ blocked });
  await assert.rejects(f.run(), /Seller requested blocked origins/);
  assert.equal(f.evidence.blockedCount, 3);
  assert.equal(f.captured(), false);
});
test("unexpected routes do not leak query, raw URL or path", () => {
  assert.deepEqual(classifyProductRoute("https://other.test/user/private?token=secret", origin), {
    expectedOrigin: false,
    pathClass: "other",
  });
});

test("synthetic release metadata fulfills exactly the selected GET locally", async () => {
  const calls = [];
  const route = {
    request: () => ({
      method: () => "GET",
      url: () => syntheticReleaseMetadata.url,
    }),
    fulfill: async (response) => calls.push(response),
  };
  assert.equal(await fulfillSyntheticReleaseMetadata(route, true), true);
  assert.deepEqual(calls, [
    {
      status: 200,
      contentType: "application/json",
      headers: {
        "access-control-allow-origin": "http://127.0.0.1:18085",
        "cache-control": "no-store",
      },
      body: '{"version":"0.0.0"}',
    },
  ]);
});

test("fixture cannot permit APK, query variants, other hosts, POST or implicit activation", async () => {
  const url = syntheticReleaseMetadata.url;
  const attempts = [
    [url, "GET", undefined],
    [url, "GET", false],
    [url, "POST", true],
    [url.replace(".apk.json", ".apk"), "GET", true],
    [url + "?anything=1", "GET", true],
    [url.replace("descargas.eav-labs.com", "other.test"), "GET", true],
    [url.replace("negocio", "tienda"), "GET", true],
  ];
  for (const [target, method, enabled] of attempts) {
    assert.equal(
      await fulfillSyntheticReleaseMetadata(
        {
          request: () => ({ method: () => method, url: () => target }),
          fulfill: async () => assert.fail("Unexpected fulfillment"),
        },
        enabled,
      ),
      false,
    );
  }
});
