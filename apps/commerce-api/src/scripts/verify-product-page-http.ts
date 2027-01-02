import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { productLabEnabled } from "../lib/seller-product-lab-reader";

type Row = Record<string, any>;
const BASE = "http://127.0.0.1:19081";
const pagePath = "/vendor/agestyles/products/page";
const exportPath = "/vendor/agestyles/products/export";
export default async function verifyProductPageHttp({ container }: ExecArgs) {
  assert(productLabEnabled(process.env));
  const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  assert(password && password.length >= 12);
  assert(key && key.startsWith("pk_"));
  const native = container.resolve(ContainerRegistrationKeys.QUERY);
  const evidence: Row[] = [];
  let totalRequests = 0;
  async function request(path: string, headers: Record<string, string>, status = 200, body?: Row) {
    const start = performance.now();
    const response = await fetch(BASE + path, {
      headers: {
        ...headers,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      method: body ? "POST" : "GET",
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    const raw = await response.text();
    totalRequests++;
    assert.equal(response.status, status, "Disposable Products HTTP: " + path.split("?")[0]);
    return {
      data: (raw ? JSON.parse(raw) : {}) as Row,
      ms: performance.now() - start,
      bytes: Buffer.byteLength(raw),
      noStore: /(?:^|,\s*)no-store(?:$|,)/.test(response.headers.get("cache-control") ?? ""),
    };
  }
  const regionResponse = await request("/store/regions?fields=id,currency_code", {
    "x-publishable-api-key": key,
  });
  const region = (regionResponse.data.regions as Row[]).find((r) => r.currency_code === "eur");
  assert(region && typeof region.id === "string");
  const regions = regionResponse.data.regions as Row[];
  const shops = await Promise.all(
    [
      {
        handle: "agestyles-lab-a2",
        email: "seller@mercur.dev",
        sku: "AGESTYLES-LAB-A2-COMMON-01",
      },
      {
        handle: "agestyles-lab-b2",
        email: "kickz@mercur.dev",
        sku: "AGESTYLES-LAB-B2-COMMON-01",
      },
    ].map(async (f) => {
      const { data } = await native.graph({
        entity: "seller",
        fields: ["id", "handle", "metadata"],
        filters: { handle: f.handle },
      });
      assert(data.length === 1);
      const seller = data[0] as Row;
      assert(
        seller?.handle === f.handle && seller.metadata?.agestyles_lab_fixture === "multi-store-v1",
      );
      const { data: login } = await request("/auth/member/emailpass", {}, 200, {
        email: f.email,
        password,
      });
      assert(typeof login.token === "string" && login.token.length > 20);
      const headers = {
        authorization: "Bearer " + login.token,
        "x-seller-id": String(seller.id),
        "x-publishable-api-key": key,
      };
      const { data: me } = await request(
        "/vendor/members/me?fields=id,is_owner,permissions",
        headers,
      );
      assert(me.seller_member?.is_owner === true);
      return { sellerId: String(seller.id), headers, f };
    }),
  );
  async function page(
    index: number,
    query: Record<string, string> = {},
    status = 200,
    headers = shops[index]!.headers,
  ) {
    const result = await request(
      pagePath + "?" + new URLSearchParams({ region_id: region!.id, ...query }),
      headers,
      status,
    );
    if (status === 200) assert(result.noStore);
    else assert(!result.data.page && !result.data.products);
    return result;
  }
  const versions: string[] = [];
  const allIds: string[][] = [];
  for (let i = 0; i < shops.length; i++) {
    const shop = shops[i]!;
    const first = await page(i, { limit: "4", sort: "name" });
    const { version, page: one, diagnostic } = first.data;
    assert(
      /^[0-9a-f]{64}$/.test(version) &&
        one.complete === true &&
        Number.isSafeInteger(one.count) &&
        one.count >= 1,
    );
    assert(one.capabilities.prices === true && one.capabilities.stock === true);
    assert(
      diagnostic.sourceBytes > 0 &&
        diagnostic.totalMs >= 0 &&
        diagnostic.sourceBytes <= 4 * 1024 * 1024,
    );
    const ids = (one.rows as Row[]).map((r) => r.product.id as string);
    let offset = one.nextOffset;
    const pageSamples = [{ ms: first.ms, bytes: first.bytes, diagnostic }];
    for (let rounds = 0; offset !== null && rounds < 100; rounds++) {
      const response = await page(i, {
        limit: "4",
        offset: String(offset),
        sort: "name",
        version,
      });
      assert.equal(response.data.version, version);
      assert.equal(response.data.page.count, one.count);
      assert.deepEqual(response.data.page.facets, one.facets);
      const rows = (response.data.page.rows as Row[]).map((r) => r.product.id as string);
      assert(rows.length > 0 && rows.every((id) => !ids.includes(id)));
      ids.push(...rows);
      offset = response.data.page.nextOffset;
      pageSamples.push({
        ms: response.ms,
        bytes: response.bytes,
        diagnostic: response.data.diagnostic,
      });
    }
    assert.equal(ids.length, one.count);
    const legacy = await request(
      "/vendor/products?fields=id,status,metadata&limit=100&offset=0",
      shop.headers,
    );
    assert(legacy.data.count <= 100 && legacy.data.products.length === legacy.data.count);
    const legacyActive = (legacy.data.products as Row[])
      .filter((p) => !p.metadata?.agestyles_archived_at)
      .map((p) => p.id)
      .sort();
    assert.deepEqual([...ids].sort(), legacyActive);
    allIds.push(ids);
    versions.push(version);
    const ownSku = await page(i, { q: shop.f.sku });
    const foreignSku = await page(i, { q: shops[1 - i]!.f.sku });
    assert(ownSku.data.page.count > 0 && foreignSku.data.page.count === 0);
    const ownRow = (ownSku.data.page.rows as Row[]).find((r) =>
      (r.product.variants as Row[]).some((v) => v.sku === shop.f.sku),
    );
    assert(ownRow);
    const publicOffers = await request(
      "/store/offers?" +
        new URLSearchParams({
          seller_id: shop.sellerId,
          region_id: region.id,
          limit: "100",
          offset: "0",
          fields:
            "id,seller_id,product_id,variant_id,sku,product_variant.price_set.id,calculated_price,in_stock,inventory_quantity",
        }),
      { "x-publishable-api-key": key },
    );
    assert(
      publicOffers.data.count <= 100 && publicOffers.data.offers.length === publicOffers.data.count,
    );
    const ofProduct = (publicOffers.data.offers as Row[]).filter(
      (o) => o.product_id === ownRow.product.id,
    );
    const exactOffer = ofProduct.find((o) => o.sku === shop.f.sku);
    assert(
      exactOffer?.seller_id === shop.sellerId &&
        exactOffer.calculated_price?.currency_code === "eur" &&
        Number(exactOffer.calculated_price.calculated_amount) === 49,
    );
    const amounts = ofProduct.flatMap((o) =>
      o.calculated_price?.calculated_amount != null
        ? [Number(o.calculated_price.calculated_amount)]
        : [],
    );
    assert(
      amounts.length > 0 &&
        ownRow.price?.amount === Math.min(...amounts) &&
        ownRow.price.currency_code === "eur",
    );

    await page(i, { limit: "4", offset: "4" }, 409);
    await page(i, { version, sort: "invalid" }, 400);
    await page(i, { region_id: "reg_missing_AG358" }, 400);
    await page(i, {}, 400, {
      ...shop.headers,
      "x-publishable-api-key": "pk_missing_AG358",
    });
    await page(i, {}, 403, {
      ...shop.headers,
      "x-seller-id": shops[1 - i]!.sellerId,
    });
    const selected = await request(exportPath, shop.headers, 200, {
      region_id: region.id,
      version,
      query: {},
      selection: { mode: "selected", ids: [ids[0]!] },
    });
    assert(
      selected.noStore && selected.data.count === 1 && selected.data.products[0]?.id === ids[0],
    );
    const filtered = await request(exportPath, shop.headers, 200, {
      region_id: region.id,
      version,
      query: { q: shop.f.sku },
      selection: { mode: "filtered" },
    });
    assert(filtered.noStore && filtered.data.count === ownSku.data.page.count);
    assert.deepEqual(
      (filtered.data.products as Row[]).map((p) => p.id).sort(),
      (ownSku.data.page.rows as Row[]).map((r) => r.product.id).sort(),
    );
    const whole = await request(exportPath, shop.headers, 200, {
      region_id: region.id,
      version,
      selection: { mode: "catalogue" },
    });
    assert(whole.noStore && whole.data.count === legacy.data.count);
    assert.deepEqual(
      (whole.data.products as Row[]).map((p) => p.id).sort(),
      (legacy.data.products as Row[]).map((p) => p.id).sort(),
    );
    const discounts = await request("/vendor/agestyles/discounts", shop.headers);
    const order = (r: Row) => String(r.variant_id);
    const normalize = (arr: Row[]) =>
      arr
        .map((r) => ({
          product_id: r.product_id,
          variant_id: r.variant_id,
          sku: r.sku ?? null,
          price: r.price ?? null,
          currency_code: r.currency_code,
          available: r.available ?? null,
        }))
        .sort((a, b) => order(a).localeCompare(order(b)));
    const wholeSet = new Set((whole.data.products as Row[]).map((p) => p.id));
    assert.deepEqual(
      normalize(whole.data.offers),
      normalize((discounts.data.offers as Row[]).filter((o) => wholeSet.has(o.product_id))),
    );
    const missing = await request(exportPath, shop.headers, 400, {
      region_id: region.id,
      version,
      selection: { mode: "selected", ids: ["prod_missing_AG358"] },
    });
    assert(!missing.data.products);
    evidence.push({
      fixture: shop.f.handle,
      count: one.count,
      wholeCount: whole.data.count,
      offerRows: whole.data.offers.length,
      pageSamples,
      selectedBytes: selected.bytes,
      wholeBytes: whole.bytes,
      foreignDenied: true,
      privateExportExact: true,
      publicPrice: ownRow.price,
    });
  }
  assert.notEqual(versions[0], versions[1]);
  await page(1, { version: versions[0]! }, 409);
  const marker = randomUUID();
  const title = "AG358 isolated draft " + marker;
  const mark = shops[0]!.sellerId + ":" + marker;
  const findDraft = async () => {
    const { data } = await native.graph({
      entity: "product",
      fields: ["id", "title", "status", "metadata"],
      filters: { title },
    });
    assert(data.length <= 1);
    const row = data[0] as Row | undefined;
    if (row)
      assert(
        row.title === title &&
          row.status === "draft" &&
          row.metadata?.agestyles_request_id === mark &&
          typeof row.id === "string",
      );
    return row;
  };
  assert.equal(await findDraft(), undefined);
  let createdId: string | undefined;
  let createdVersion: string | undefined;
  try {
    const created = await request("/vendor/agestyles/products", shops[0]!.headers, 201, {
      title,
      request_id: marker,
      draft: true,
      variants: [{ title: "Única" }],
    });
    assert(created.data.product?.status === "draft" && typeof created.data.product.id === "string");
    createdId = created.data.product.id;
    assert.equal((await findDraft())?.id, createdId);
    const stale = await page(0, { version: versions[0]!, offset: "4", limit: "4" }, 409);
    assert(!stale.data.page);
    await request(exportPath, shops[0]!.headers, 409, {
      region_id: region.id,
      version: versions[0],
      selection: { mode: "catalogue" },
    });
    const own = await page(0, { q: title, status: "draft" });
    createdVersion = own.data.version;
    assert(createdVersion !== versions[0] && own.data.page.count === 1);
    assert.equal(own.data.page.rows[0]?.product.id, createdId);
    assert(own.data.page.rows[0]?.available === null && own.data.page.rows[0]?.price === null);
    const other = await page(1, {
      q: title,
      status: "draft",
      version: versions[1]!,
    });
    assert.equal(other.data.page.count, 0);
  } finally {
    const row = await findDraft();
    if (row) {
      if (createdId !== undefined) assert.equal(row.id, createdId);
      const cleanup = await request(
        "/vendor/agestyles/products/" + row.id + "/changes",
        shops[0]!.headers,
        200,
        { action: "delete" },
      );
      assert.equal(cleanup.data.deleted, true);
      assert.equal(await findDraft(), undefined);
    } else if (createdId !== undefined) {
      await request("/vendor/products/" + createdId + "?fields=id", shops[0]!.headers, 404);
    }
  }
  if (createdVersion) await page(0, { version: createdVersion }, 409);
  const restored = await page(0, { sort: "name" });
  assert.equal(restored.data.version, versions[0]);
  assert.deepEqual(
    (restored.data.page.rows as Row[]).map((r) => r.product.id),
    allIds[0]!.slice(0, 40),
  );
  console.log(
    "AGESTYLES_PRODUCT_LAB_HTTP " +
      JSON.stringify({
        evidence,
        totalRequests,
        staleMutation: true,
        cleanup: true,
        crossSellerVersionDenied: true,
        regionCurrencies: regions.map((r) => r.currency_code),
      }),
  );
}
