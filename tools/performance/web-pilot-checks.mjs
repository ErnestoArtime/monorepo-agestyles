import assert from "node:assert/strict";

/** Only classification of current route is retained; no unexpected URL is logged. */
export function classifyProductRoute(rawUrl, expectedOrigin) {
  try {
    const url = new URL(rawUrl);
    return {
      expectedOrigin: url.origin === expectedOrigin,
      pathClass: ["/products", "/products/"].includes(url.pathname)
        ? url.pathname
        : "other",
    };
  } catch {
    return { expectedOrigin: false, pathClass: "other" };
  }
}

/** HTTP and WebSocket origins only. No path/query/userinfo/body/headers. */
export function recordBlocked(blocked, rawUrl, kind, stage) {
  let origin = "unparsed";
  try {
    const url = new URL(rawUrl);
    if (["http:", "https:", "ws:", "wss:"].includes(url.protocol)) {
      origin = url.origin;
    }
  } catch {
    // Never retain raw input.
  }
  blocked.push({ origin, kind, stage });
}

/**
 * Keep all original readiness checks. Each stage captures its safe evidence
 * before asserting, so the failure artifact identifies the exact predicate.
 */
export async function checkSellerProducts({
  page,
  expectedOrigin,
  titleVisible,
  step,
  blocked,
  evidence,
  capture,
}) {
  await step("seller-products-navigation", async () => {
    const response = await page.goto(expectedOrigin + "/products", {
      waitUntil: "domcontentloaded",
    });
    evidence.navigationStatus = response?.status() ?? null;
    assert(response?.ok(), "Product navigation not successful");
  });
  const title = await step("seller-products-seed-visible", async () => {
    evidence.seedTitleVisible = false;
    const result = await titleVisible(page);
    evidence.seedTitleVisible = Boolean(result);
    assert(result, "Synthetic product not visible");
    return result;
  });
  await step("seller-products-path", async () => {
    evidence.route = classifyProductRoute(page.url(), expectedOrigin);
    assert(evidence.route.expectedOrigin, "Unexpected product origin");
    assert.equal(
      evidence.route.pathClass,
      "/products",
      "Unexpected product path",
    );
  });
  await step("seller-products-egress", () => {
    evidence.blockedCount = blocked.length;
    assert.equal(blocked.length, 0, "Seller requested blocked origins");
  });
  await step("seller-products-capture", capture);
  return title;
}
