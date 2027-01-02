import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const api = "http://127.0.0.1:19081";
const gateway = "http://127.0.0.1:19182";
const browserOrigin = "http://127.0.0.1:18083";
const targetTitle = "Meridian Wire Buckle Clog";
const excludeTitle = "Meridian Clog Slide";
const queries = ["Wire Buckle", targetTitle, "zz-ag348-no-such-product"];
const sha = (value) => createHash("sha256").update(value).digest("hex");

function ensure(condition, code) {
  if (!condition) throw new Error(code);
}
export function validateProbeEnv(env) {
  ensure(
    env.GITHUB_ACTIONS === "true" && env.AGESTYLES_CI_DISPOSABLE === "true",
    "disposable-ci-required",
  );
  ensure(env.EXPO_PUBLIC_MEDUSA_URL === api, "exact-loopback-required");
  ensure(
    /^pk_[a-zA-Z0-9]+$/.test(env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY ?? ""),
    "publishable-key-required",
  );
}

function localUrl(origin, path, params = {}) {
  ensure([api, gateway].includes(origin), "nonlocal-origin");
  ensure(["/store/regions", "/store/agestyles/catalog"].includes(path), "unexpected-path");
  const url = new URL(path, origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  return url;
}
function productList(data) {
  const rows = data?.products;
  ensure(Array.isArray(rows) && rows.length <= 100, "catalog-products-invalid");
  ensure(
    rows.every((r) => typeof r.id === "string" && r.id.length > 0 && typeof r.title === "string"),
    "catalog-product-identity-invalid",
  );
  ensure(new Set(rows.map((r) => r.id)).size === rows.length, "duplicate-catalog-id");
  return rows;
}

export async function probeSearch(fetchJson, origin) {
  const regionResponse = await fetchJson(localUrl(origin, "/store/regions", { limit: 20 }));
  ensure(regionResponse.status === 200, "regions-status");
  const regions = regionResponse.data?.regions;
  ensure(Array.isArray(regions) && regions.length > 0 && regions.length <= 20, "regions-invalid");
  const results = [];
  for (const region of regions) {
    ensure(typeof region.id === "string" && region.id.length > 0, "region-id-invalid");
    const params = { region_id: region.id, sort: "featured", offset: 0, limit: 100 };
    const full = await fetchJson(localUrl(origin, "/store/agestyles/catalog", params));
    ensure(full.status === 200, "catalog-unfiltered-status");
    const all = productList(full.data);
    const targets = all.filter((r) => r.title === targetTitle);
    const excluded = all.filter((r) => r.title === excludeTitle);
    if (!targets.length || !excluded.length) continue;
    ensure(targets.length === 1 && excluded.length === 1, "fixture-title-ambiguous");
    const target = targets[0],
      other = excluded[0];
    const result = {
      region: /^[a-z]{3}$/i.test(region.currency_code ?? "") ? region.currency_code : "unknown",
      regionHash: sha(region.id),
      baselineCount: all.length,
      targetHash: sha(target.id),
      excludedHash: sha(other.id),
      queries: [],
    };
    for (const [i, q] of queries.entries()) {
      const response = await fetchJson(
        localUrl(origin, "/store/agestyles/catalog", { ...params, q }),
      );
      ensure(response.status === 200, "catalog-query-status");
      const rows = productList(response.data);
      ensure(!rows.some((r) => r.id === other.id), "query-excluded-fixture-present");
      if (i < 2)
        ensure(
          rows.some((r) => r.id === target.id && r.title === targetTitle),
          "query-target-id-missing",
        );
      else ensure(rows.length === 0, "negative-query-not-empty");
      result.queries.push({
        query: q,
        status: response.status,
        count: rows.length,
        targetMatched: rows.some((r) => r.id === target.id),
        excludedMatched: false,
        idsHash: sha(JSON.stringify(rows.map((r) => r.id).sort())),
      });
    }
    results.push(result);
  }
  ensure(results.length > 0, "no-region-with-both-fixtures");
  return results;
}

async function startGateway() {
  const child = spawn(process.execPath, ["tools/scripts/buyer-lab-gateway.mjs"], {
    env: {
      PATH: process.env.PATH,
      GATEWAY_PREFIX: "",
      GATEWAY_PORT: "19182",
      UPSTREAM_PORT: "19081",
      ALLOWED_ORIGINS: browserOrigin,
    },
    stdio: ["ignore", "pipe", "ignore"],
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("gateway-start-timeout")), 10000);
      let out = "";
      child.once("error", () => {
        clearTimeout(timer);
        reject(new Error("gateway-start-error"));
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("gateway-exit-early"));
      });
      child.stdout.on("data", (chunk) => {
        out = (out + chunk.toString()).slice(-300);
        if (out.includes("listening on 127.0.0.1:19182")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    return child;
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function main() {
  validateProbeEnv(process.env);
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  const fetchJson = async (url) => {
    const response = await fetch(url, {
      headers: { "x-publishable-api-key": key, origin: browserOrigin },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    return { status: response.status, data: response.ok ? await response.json() : null };
  };
  const direct = await probeSearch(fetchJson, api);
  const child = await startGateway();
  try {
    const throughGateway = await probeSearch(fetchJson, gateway);
    ensure(JSON.stringify(direct) === JSON.stringify(throughGateway), "gateway-search-divergence");
    console.log(
      "Synthetic storefront search probe",
      JSON.stringify({ synthetic: true, ok: true, direct: throughGateway, gatewayParity: true }),
    );
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await Promise.race([
        once(child, "exit"),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    // Never print raw fetch errors, response bodies, keys or dynamic identifiers.
    const allowed =
      /^(?:disposable-ci-required|exact-loopback-required|publishable-key-required|nonlocal-origin|unexpected-path|catalog-products-invalid|catalog-product-identity-invalid|duplicate-catalog-id|regions-status|regions-invalid|region-id-invalid|catalog-unfiltered-status|fixture-title-ambiguous|catalog-query-status|query-excluded-fixture-present|query-target-id-missing|negative-query-not-empty|no-region-with-both-fixtures|gateway-start-timeout|gateway-start-error|gateway-exit-early|gateway-search-divergence)$/;
    console.error(
      "Synthetic storefront search probe failed:",
      allowed.test(error?.message ?? "") ? error.message : "request-failed",
    );
    process.exitCode = 1;
  });
}
