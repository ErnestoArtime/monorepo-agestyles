import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DIRECT = "http://127.0.0.1:19081";
const GATEWAY = "http://127.0.0.1:19183/negocio";
const ORIGIN = "http://127.0.0.1:18085";
const SELLER = "Sole Society";
const OTHER = "Kickz Corner";
const EMAIL = "seller@mercur.dev";

export function validateEnvironment(env) {
  assert.equal(env.AGESTYLES_CI_DISPOSABLE, "true", "Only disposable fixtures");
  assert(
    /^pk_[a-zA-Z0-9]+$/.test(env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY ?? ""),
    "Missing laboratory key",
  );
  assert(
    env.AGESTYLES_LAB_SEEDED_PASSWORD?.length >= 12,
    "Missing laboratory password",
  );
}

function unwrap(body) {
  return body?.data ?? body;
}

export async function probeSeller(
  base,
  { password, key, otherSellerId, fetcher = fetch, report = [] },
) {
  assert([DIRECT, GATEWAY].includes(base), "Only explicit laboratory origins");
  const viaGateway = base === GATEWAY;
  const stagePrefix = viaGateway ? "gateway" : "direct";
  const stage = (name) => stagePrefix + "/" + name;
  async function request(
    name,
    path,
    { method = "GET", headers = {}, body, status = 200, parse = true } = {},
  ) {
    const start = performance.now();
    let response;
    try {
      response = await fetcher(base + path, {
        method,
        headers: {
          ...(viaGateway ? { origin: ORIGIN } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      report.push({
        stage: stage(name),
        status: null,
        durationMs: performance.now() - start,
      });
      throw Error(stage(name) + " request failed");
    }
    report.push({
      stage: stage(name),
      status: response.status,
      durationMs: performance.now() - start,
    });
    const accepted = Array.isArray(status) ? status : [status];
    assert(
      accepted.includes(response.status),
      stage(name) + " unexpected HTTP status: " + response.status,
    );
    if (viaGateway) {
      assert.equal(
        response.headers.get("access-control-allow-origin"),
        ORIGIN,
        stage(name) + " incorrect CORS",
      );
    }
    if (!parse || method === "OPTIONS" || response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      throw Error(stage(name) + " invalid JSON");
    }
  }

  if (viaGateway) {
    for (const [name, path, method, headers] of [
      ["cors-auth", "/auth/member/emailpass", "POST", "content-type"],
      ["cors-membership", "/vendor/sellers?limit=50", "GET", "authorization"],
      [
        "cors-select",
        "/vendor/sellers/select",
        "POST",
        "authorization,content-type",
      ],
      [
        "cors-role",
        "/vendor/members/me?fields=id,is_owner,permissions",
        "GET",
        "authorization,x-seller-id",
      ],
    ]) {
      await request(name, path, {
        method: "OPTIONS",
        headers: {
          "access-control-request-method": method,
          "access-control-request-headers": headers,
        },
        status: 204,
      });
    }
  }

  const publicSellers = viaGateway
    ? null
    : unwrap(
        await request("public-seed-sellers", "/store/sellers?fields=id,name", {
          headers: { "x-publishable-api-key": key },
        }),
      )?.sellers;
  const foreignId = viaGateway
    ? otherSellerId
    : publicSellers?.find((seller) => seller.name === OTHER)?.id;
  assert(
    foreignId,
    stage("public-seed-sellers") + " missing foreign seed seller",
  );
  const auth = unwrap(
    await request("member-login", "/auth/member/emailpass", {
      method: "POST",
      body: { email: EMAIL, password },
    }),
  );
  assert(
    typeof auth?.token === "string" && auth.token.length > 20,
    stage("member-login") + " missing token",
  );
  const authorization = "Bearer " + auth.token;
  const accounts = unwrap(
    await request("list-memberships", "/vendor/sellers?limit=50", {
      headers: { authorization },
    }),
  );
  const memberships = accounts?.seller_members ?? accounts?.members;
  assert(
    Array.isArray(memberships),
    stage("list-memberships") + " invalid memberships",
  );
  const choice = memberships.find((entry) => entry.seller?.name === SELLER);
  const sellerId = choice?.seller?.id ?? choice?.seller_id;
  assert(
    sellerId && sellerId !== foreignId,
    stage("list-memberships") + " unexpected seller",
  );
  assert(
    !["suspended", "terminated"].includes(choice?.seller?.status),
    stage("list-memberships") + " blocked seed seller",
  );
  await request("select-seller", "/vendor/sellers/select", {
    method: "POST",
    body: { seller_id: sellerId },
    headers: { authorization },
    status: [200, 201, 204],
    parse: false,
  });
  const headers = { authorization, "x-seller-id": sellerId };
  const member = unwrap(
    await request(
      "owner-role",
      "/vendor/members/me?fields=id,is_owner,role_id,permissions",
      { headers },
    ),
  )?.seller_member;
  assert.equal(member?.is_owner, true, stage("owner-role") + " seed not owner");
  assert.equal(
    member?.permissions?.members,
    "manage",
    stage("owner-role") + " role mismatch",
  );
  const products = unwrap(
    await request(
      "products",
      "/vendor/products?limit=50&fields=id,title,status,thumbnail,variants.id,variants.title",
      { headers },
    ),
  )?.products;
  assert(
    Array.isArray(products) && products.length > 0,
    stage("products") + " empty seed",
  );
  await request("foreign-store-denial", "/vendor/inventory-items?limit=1", {
    headers: { authorization, "x-seller-id": foreignId },
    status: 403,
  });
  // Only identity-neutral counts/status escape this helper. IDs are synthetic and used
  // in memory by the second probe; they are never printed or included in a report.
  return {
    otherSellerId: foreignId,
    membershipCount: memberships.length,
    productCount: products.length,
  };
}

async function main() {
  validateEnvironment(process.env);
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
  const report = [];
  let gateway;
  let summary;
  try {
    const direct = await probeSeller(DIRECT, { key, password, report });
    gateway = spawn(
      process.execPath,
      [resolve(import.meta.dirname, "../scripts/seller-lab-gateway.mjs")],
      {
        env: {
          PATH: process.env.PATH,
          GATEWAY_PREFIX: "/negocio",
          GATEWAY_PORT: "19183",
          UPSTREAM_PORT: "19081",
          ALLOWED_ORIGINS: ORIGIN,
        },
        stdio: "ignore",
      },
    );
    // Detect an unavailable/local occupied port instead of probing an unrelated process.
    const deadline = Date.now() + 10000;
    let ready = false;
    while (Date.now() < deadline && gateway.exitCode === null) {
      await delay(200);
      try {
        const health = await fetch("http://127.0.0.1:19183/healthz", {
          redirect: "error",
          signal: AbortSignal.timeout(500),
        });
        if (health.ok && gateway.exitCode === null) {
          ready = true;
          break;
        }
      } catch {
        /* gateway still starting */
      }
    }
    assert(
      ready && gateway.exitCode === null,
      "Synthetic seller gateway unavailable",
    );
    const throughGateway = await probeSeller(GATEWAY, {
      key,
      password,
      otherSellerId: direct.otherSellerId,
      report,
    });
    assert.equal(
      direct.productCount,
      throughGateway.productCount,
      "Product count differs through gateway",
    );
    assert.equal(
      direct.membershipCount,
      throughGateway.membershipCount,
      "Membership count differs through gateway",
    );
    summary = {
      membershipCount: direct.membershipCount,
      productCount: direct.productCount,
    };
    console.log(
      JSON.stringify({ synthetic: true, ok: true, summary, stages: report }),
    );
  } catch {
    // An upstream error can carry a token or credentials; never serialize exception/body.
    console.log(JSON.stringify({ synthetic: true, ok: false, stages: report }));
    process.exitCode = 1;
  } finally {
    if (gateway && gateway.exitCode === null && gateway.signalCode === null) {
      const exited = once(gateway, "exit");
      gateway.kill();
      await Promise.race([exited, delay(1000)]);
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await main();
}
