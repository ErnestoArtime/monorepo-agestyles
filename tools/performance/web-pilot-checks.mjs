import assert from "node:assert/strict";

/** Only classification of current route is retained; no unexpected URL is logged. */
export function classifyProductRoute(rawUrl, expectedOrigin) {
  try {
    const url = new URL(rawUrl);
    return {
      expectedOrigin: url.origin === expectedOrigin,
      pathClass: ["/products", "/products/"].includes(url.pathname) ? url.pathname : "other",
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
    assert.equal(evidence.route.pathClass, "/products", "Unexpected product path");
  });
  await step("seller-products-egress", () => {
    evidence.blockedCount = blocked.length;
    assert.equal(blocked.length, 0, "Seller requested blocked origins");
  });
  await step("seller-products-capture", capture);
  return title;
}

export const syntheticReleaseMetadata = {
  url: "https://descargas.eav-labs.com/releases/agestyles-negocio-latest.apk.json",
  version: "0.0.0",
  origin: "http://127.0.0.1:18085",
};

/**
 * The production link asks for a small version JSON. In the isolated lab only,
 * satisfy exactly that GET without performing a remote request. This is not
 * an allowed external origin: downloads, query variants, and other paths still
 * reach the normal deny rule and the browser UID firewall.
 */
export async function fulfillSyntheticReleaseMetadata(route, enabled) {
  const request = route.request();
  if (
    enabled !== true ||
    request.method() !== "GET" ||
    request.url() !== syntheticReleaseMetadata.url
  ) {
    return false;
  }
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: {
      "access-control-allow-origin": syntheticReleaseMetadata.origin,
      "cache-control": "no-store",
    },
    body: JSON.stringify({ version: syntheticReleaseMetadata.version }),
  });
  return true;
}

/** Real browser preflight before expensive lab builds. Browser UID firewall stays active. */
export async function verifyReleaseMetadataInBrowser(browser) {
  const { createServer } = await import("node:http");
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><title>Synthetic metadata preflight</title>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(18085, "127.0.0.1", resolve);
  });
  let context;
  try {
    context = await browser.newContext({ serviceWorkers: "block" });
    let fulfilled = 0;
    let rejected = 0;
    await context.route("**/*", async (route) => {
      if (await fulfillSyntheticReleaseMetadata(route, true)) {
        fulfilled++;
      } else if (new URL(route.request().url()).origin === syntheticReleaseMetadata.origin) {
        await route.continue();
      } else {
        rejected++;
        await route.abort();
      }
    });
    const page = await context.newPage();
    assert((await page.goto(syntheticReleaseMetadata.origin))?.ok());
    const result = await page.evaluate(async (url) => {
      const version = (await (await fetch(url)).json()).version;
      const denied = [];
      for (const [target, method] of [
        [url + "?q=1", "GET"],
        [url.replace(".apk.json", ".apk"), "GET"],
        [url, "POST"],
      ]) {
        try {
          await fetch(target, { method });
          denied.push(false);
        } catch {
          denied.push(true);
        }
      }
      return { version, denied };
    }, syntheticReleaseMetadata.url);
    assert.equal(result.version, syntheticReleaseMetadata.version);
    assert.deepEqual(result.denied, [true, true, true]);
    assert.equal(fulfilled, 1);
    assert.equal(rejected, 3);
    return { version: result.version, fulfilled, rejected };
  } finally {
    try {
      await context?.close();
    } finally {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }
}
