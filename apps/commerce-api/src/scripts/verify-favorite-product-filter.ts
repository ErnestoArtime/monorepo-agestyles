import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

type Row = Record<string, any>;
const BASE = "http://127.0.0.1:19081";
const FIELDS = "*variants.calculated_price,+variants.inventory_quantity";

class UnsupportedFilterEncoding extends Error {
  constructor(
    readonly encoding: string,
    readonly httpStatus: number,
  ) {
    super("Filter encoding rejected by disposable HTTP endpoint");
  }
}

type FavoriteFilterFixture = {
  variantId: string;
  regions: readonly [
    { id: string; currency: "eur"; amount: number },
    { id: string; currency: "usd"; amount: number },
  ];
};

export default async function verifyFavoriteProductFilter(
  { container }: ExecArgs,
  fixture?: FavoriteFilterFixture,
) {
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, BASE);
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
  assert(key?.startsWith("pk_"));
  assert(password && password.length >= 12);
  const publicHeaders = { "x-publishable-api-key": key! };
  let requests = 0;
  let bytes = 0;
  async function request(
    path: string,
    headers: Record<string, string>,
    expected: number | number[] = 200,
    body?: unknown,
  ) {
    assert(path.startsWith("/") && !path.startsWith("//"));
    const response = await fetch(BASE + path, {
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      method: body ? "POST" : "GET",
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    const raw = await response.text();
    requests++;
    bytes += Buffer.byteLength(raw);
    assert(
      (Array.isArray(expected) ? expected : [expected]).includes(response.status),
      "Unexpected disposable HTTP status " + response.status + " for " + path.split("?")[0],
    );
    return { status: response.status, json: (raw ? JSON.parse(raw) : {}) as Row };
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const shops = await Promise.all(
    [
      { handle: "agestyles-lab-a2", email: "seller@mercur.dev" },
      { handle: "agestyles-lab-b2", email: "kickz@mercur.dev" },
    ].map(async (f) => {
      const { data } = await query.graph({
        entity: "seller",
        fields: ["id", "handle", "metadata"],
        filters: { handle: f.handle },
      });
      assert.equal(data.length, 1);
      const seller = data[0] as Row;
      assert.equal(seller.metadata?.agestyles_lab_fixture, "multi-store-v1");
      const {
        json: { token },
      } = await request("/auth/member/emailpass", {}, 200, {
        email: f.email,
        password,
      });
      assert(typeof token === "string");
      const headers = { authorization: "Bearer " + token, "x-seller-id": String(seller.id) };
      const {
        json: { seller_member },
      } = await request("/vendor/members/me?fields=id,is_owner,permissions", headers);
      assert(seller_member?.is_owner === true && seller_member.permissions?.products === "manage");
      return { id: String(seller.id), headers };
    }),
  );
  assert.notEqual(shops[0]!.id, shops[1]!.id);
  assert(fixture, "Invoke only during the AG320 temporary EUR/USD priced fixture");
  assert(fixture.variantId && fixture.regions[0].id !== fixture.regions[1].id);
  const selectedRegions: Row[] = [];
  for (const expected of fixture.regions) {
    const {
      json: { region },
    } = await request(
      "/store/regions/" + encodeURIComponent(expected.id) + "?fields=id,currency_code",
      publicHeaders,
    );
    assert.equal(region?.id, expected.id);
    assert.equal(region?.currency_code, expected.currency);
    selectedRegions.push({
      id: region.id,
      currency_code: region.currency_code,
      expectedAmount: expected.amount,
    });
  }
  const marker = randomUUID();
  const title = "AG340 isolated draft " + marker;
  const draftMark = shops[0]!.id + ":" + marker;
  const unknown = "prod_ag340_missing_" + marker;
  const findDraft = async () => {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "title", "status", "metadata"],
      filters: { title },
    });
    assert(data.length <= 1);
    const row = data[0] as Row | undefined;
    if (row)
      assert(
        row.title === title &&
          row.metadata?.agestyles_request_id === draftMark &&
          row.status === "draft" &&
          typeof row.id === "string",
        "Refuse cleanup of another record",
      );
    return row;
  };
  assert.equal(await findDraft(), undefined);
  const list = async (
    region: Row,
    ids?: string | string[],
    offset = 0,
    limit = 100,
    order?: string,
    headers: Record<string, string> = publicHeaders,
    expected: number | number[] | undefined = undefined,
    encoding: "indexed" | "brackets" = "indexed",
  ) => {
    const qs = new URLSearchParams({
      region_id: region.id,
      offset: String(offset),
      limit: String(limit),
      fields: FIELDS,
    });
    if (typeof ids === "string") qs.set("id", ids);
    else if (ids)
      ids.forEach((id, index) => qs.append(encoding === "indexed" ? `id[${index}]` : "id[]", id));
    if (order) qs.set("order", order);
    const response = await request(
      "/store/products?" + qs.toString(),
      headers,
      expected ?? (ids === undefined ? 200 : [200, 400, 422]),
    );
    if (expected === undefined && [400, 422].includes(response.status)) {
      throw new UnsupportedFilterEncoding(
        typeof ids === "string" ? "scalar" : encoding,
        response.status,
      );
    }
    if (response.status !== 200) return { status: response.status, rows: [] as Row[], count: 0 };
    assert(Array.isArray(response.json.products));
    const rows = response.json.products as Row[];
    assert(rows.every((row) => typeof row.id === "string"));
    assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, "Duplicate returned IDs");
    const count = Number(response.json.count);
    assert(Number.isFinite(count) && count >= rows.length);
    return { status: response.status, rows, count };
  };
  const ids = (rows: Row[]) => rows.map((row) => String(row.id));
  const projection = (rows: Row[]) =>
    rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      thumbnail: row.thumbnail,
      variants: ((row.variants ?? []) as Row[])
        .map((v) => ({
          id: v.id,
          inventory_quantity: v.inventory_quantity,
          amount: v.calculated_price?.calculated_amount,
          currency: v.calculated_price?.currency_code,
          offer_id: v.offer_id,
        }))
        .sort((a, b) => String(a.id).localeCompare(String(b.id))),
    }));
  const evidence: Row[] = [];
  let orderMatches = true;
  let unsupported: UnsupportedFilterEncoding | undefined;
  let draftId: string | undefined;
  try {
    const {
      json: { product, repeated },
    } = await request("/vendor/agestyles/products", shops[0]!.headers, 201, {
      title,
      request_id: marker,
      draft: true,
      variants: [{ title: "Única" }],
    });
    assert.equal(repeated, false);
    assert(product?.status === "draft" && typeof product.id === "string");
    draftId = product.id;
    assert.equal((await findDraft())?.id, draftId);
    await request("/vendor/products/" + draftId + "?fields=id,status", shops[0]!.headers);
    await request("/vendor/products/" + draftId + "?fields=id,status", shops[1]!.headers, 404);
    for (const region of selectedRegions) {
      const baseline: Row[] = [];
      let count = 0;
      for (let offset = 0; offset < 1000; offset += 100) {
        const page = await list(region, undefined, offset);
        count = page.count;
        baseline.push(...page.rows);
        if (!page.rows.length || baseline.length >= count) break;
      }
      assert.equal(
        baseline.length,
        count,
        "Require bounded complete disposable baseline (<1000 rows)",
      );
      assert.equal(new Set(ids(baseline)).size, baseline.length);
      assert(baseline.length >= 3 && !ids(baseline).includes(draftId!));
      const pricedProduct = baseline.find((row) =>
        ((row.variants ?? []) as Row[]).some((variant) => variant.id === fixture.variantId),
      );
      assert(pricedProduct, "The AG320 priced variant must be public in this region");
      const pricedVariant = (pricedProduct.variants as Row[]).find(
        (variant) => variant.id === fixture.variantId,
      );
      assert.equal(pricedVariant?.calculated_price?.currency_code, region.currency_code);
      assert.equal(
        Number(pricedVariant?.calculated_price?.calculated_amount),
        region.expectedAmount,
      );
      const desired = [
        ...new Set([
          pricedProduct.id,
          baseline[baseline.length - 1]!.id,
          baseline[0]!.id,
          baseline[1]!.id,
          baseline[2]!.id,
        ]),
      ].slice(0, 3);
      assert.equal(desired.length, 3);
      const expected = baseline.filter((row) => desired.includes(row.id));
      const single = await list(region, desired[0]);
      assert.deepEqual(projection(single.rows), projection([pricedProduct]));
      assert.equal(single.count, 1);
      const arrays = await list(region, [...desired, desired[0], draftId!, unknown]);
      assert.equal(arrays.count, expected.length);
      const sorted = (items: Row[]) => projection(items).sort((a, b) => a.id.localeCompare(b.id));
      assert.deepEqual(
        sorted(arrays.rows),
        sorted(expected),
        "Filtered rows must retain exact regional card data",
      );
      const bracketArray = await list(
        region,
        [...desired, desired[0], draftId!, unknown],
        0,
        100,
        undefined,
        publicHeaders,
        undefined,
        "brackets",
      );
      assert.equal(bracketArray.count, expected.length);
      assert.deepEqual(sorted(bracketArray.rows), sorted(expected));
      const reversed = await list(region, [...desired].reverse());
      assert.deepEqual(sorted(reversed.rows), sorted(expected));
      const sameOrder =
        JSON.stringify(ids(arrays.rows)) === JSON.stringify(ids(expected)) &&
        JSON.stringify(ids(reversed.rows)) === JSON.stringify(ids(expected)) &&
        JSON.stringify(ids(bracketArray.rows)) === JSON.stringify(ids(expected));
      orderMatches &&= sameOrder;
      // Explicit ID ordering is diagnostic only; it does not justify changing existing UI order.
      const ordered = await list(region, desired, 0, 100, "id", publicHeaders, 200);
      assert.deepEqual(sorted(ordered.rows), sorted(expected));
      assert.equal((await list(region, draftId!)).rows.length, 0);
      assert.equal((await list(region, unknown)).rows.length, 0);
      assert.equal((await list(region, [draftId!, unknown])).count, 0);
      for (const shop of shops) {
        const foreign = await list(
          region,
          [draftId!, ...desired],
          0,
          100,
          undefined,
          { ...publicHeaders, ...shop.headers },
          [200, 401, 403],
        );
        if (foreign.status === 200) assert.deepEqual(sorted(foreign.rows), sorted(expected));
      }
      evidence.push({
        currency: region.currency_code,
        baselineCount: count,
        selected: desired.length,
        filteredCount: arrays.count,
        pricedFixtureObserved: true,
        computedFixtureAmount: region.expectedAmount,
        sameDefaultOrder: sameOrder,
        explicitIdOrder:
          JSON.stringify(ids(ordered.rows)) === JSON.stringify([...ids(ordered.rows)].sort()),
        draftExcluded: true,
        foreignRoleNoBypass: true,
      });
    }
  } catch (error) {
    if (!(error instanceof UnsupportedFilterEncoding)) throw error;
    unsupported = error;
  } finally {
    const row = await findDraft();
    if (row) {
      if (draftId) assert.equal(row.id, draftId);
      const result = await request(
        "/vendor/agestyles/products/" + row.id + "/changes",
        shops[0]!.headers,
        200,
        { action: "delete" },
      );
      assert.equal(result.json.deleted, true);
      assert.equal(await findDraft(), undefined);
    }
  }
  console.log(JSON.stringify({ evidence, requests, responseBytes: bytes, orderMatches }, null, 2));
  if (unsupported) {
    console.log(
      JSON.stringify({
        capability: "AG340_UNSUPPORTED_FILTER_ENCODING",
        encoding: unsupported.encoding,
        httpStatus: unsupported.httpStatus,
        activation: false,
      }),
    );
    return;
  }
  if (!orderMatches) {
    console.log(
      JSON.stringify({ capability: "AG340_UNSUPPORTED_DEFAULT_ORDER", activation: false }),
    );
    return;
  }
  console.log(
    "PASS: pinned public filter preserves scope, regional card data and observed default order",
  );
}
