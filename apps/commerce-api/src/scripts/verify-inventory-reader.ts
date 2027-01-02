import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { SellerRole } from "@mercurjs/types";
import { readInventoryPage, type InventoryReaderPorts } from "../lib/inventory-page-reader";
import { InventoryProjectionError, type InventoryPageQuery } from "../lib/inventory-page-rules";
import { probeInventorySqlIdentity } from "../lib/inventory-sql-identity";
import { readCompactInventory } from "../lib/inventory-compact-probe";
import { runInventoryCompactScale } from "../lib/inventory-compact-scale";
import { readSqlStock, type StockDatabase, type StockSqlQuery } from "../lib/inventory-sql-stock";

const handles = ["agestyles-lab-a2", "agestyles-lab-b2"] as const;
const fixture = "multi-store-v1";
const query: InventoryPageQuery = {
  q: "",
  filters: {},
  stock: "all",
  facet: "warehouse",
  breakdown: "warehouse",
  offset: 0,
  limit: 1,
};
type Json = Record<string, any>;
type Headers = Record<string, string>;
const now = () => performance.now();
const memberMe = "/vendor/members/me?fields=id,is_owner,role_id,permissions";

/** No real production data: only read verified fixture inventory, with short-lived roles in the
 * same disposable CI DB. Report counts, statuses and elapsed milliseconds, no IDs or tokens. */
export default async function verifyInventoryReader({ container }: ExecArgs) {
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
  const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
  const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
  assert.equal(base, "http://127.0.0.1:19081");
  assert(password && password.length >= 12, "Missing fixture password");
  const native = container.resolve(ContainerRegistrationKeys.QUERY);
  const sqlEnabled = process.env.AGESTYLES_INVENTORY_SQL_PROBE === "true";
  const identityEnabled = process.env.AGESTYLES_INVENTORY_SQL_IDENTITY_PROBE === "true";
  const compactEnabled = process.env.AGESTYLES_INVENTORY_COMPACT_PROBE === "true";
  const labEnabled = process.env.AGESTYLES_INVENTORY_PAGE_HTTP_PROBE === "true";
  const productLab = process.env.AGESTYLES_PRODUCT_LAB_HTTP === "true";
  const compactDb = compactEnabled
    ? (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as StockDatabase)
    : undefined;
  const identityDb = identityEnabled
    ? (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as StockDatabase)
    : undefined;
  const sqlDb = sqlEnabled
    ? (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as StockDatabase)
    : undefined;
  const sellerService = container.resolve("seller") as unknown as Pick<
    InventoryReaderPorts,
    "listSellerMembers"
  >;
  const traces: {
    entity: string;
    count: number | null;
    skip: number | null;
    rows: number;
    elapsedMs: number;
  }[] = [];
  const ports: InventoryReaderPorts = {
    listSellerMembers: (filters) => sellerService.listSellerMembers(filters),
    graph: async (input) => {
      const start = now();
      // The inert reader's actual Graph fields and pagination are passed through unchanged.
      const result = (await native.graph(
        input as Parameters<typeof native.graph>[0],
      )) as unknown as Awaited<ReturnType<InventoryReaderPorts["graph"]>>;
      traces.push({
        entity: input.entity,
        count: result.metadata?.count ?? null,
        skip: result.metadata?.skip ?? null,
        rows: result.data.length,
        elapsedMs: Math.round((now() - start) * 100) / 100,
      });
      return result;
    },
  };
  let requestCount = 0;
  let requestBytes = 0;
  const request = async (
    path: string,
    expected: number,
    headers: Headers = {},
    body?: unknown,
    method = "GET",
  ) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
    });
    const text = await response.text();
    requestCount++;
    requestBytes += Buffer.byteLength(text);
    assert.equal(response.status, expected, `${method} fixture HTTP status`);
    return (text ? JSON.parse(text) : {}) as Json;
  };
  const authenticate = async (
    email: string,
    secret: string,
    register = false,
  ): Promise<Headers> => {
    const { token } = await request(
      "/auth/member/emailpass" + (register ? "/register" : ""),
      200,
      {},
      { email, password: secret },
      "POST",
    );
    assert(typeof token === "string" && token.length);
    return { authorization: "Bearer " + token };
  };
  const shops = await Promise.all(
    handles.map(async (handle) => {
      const { data } = await native.graph({
        entity: "seller",
        fields: ["id", "handle", "metadata"],
        filters: { handle },
      });
      assert.equal(data.length, 1, "Missing exact fixture");
      const row = data[0] as Json;
      assert.equal(row.handle, handle);
      assert.equal(row.metadata?.agestyles_lab_fixture, fixture);
      assert(typeof row.id === "string");
      return row.id as string;
    }),
  );
  assert.notEqual(shops[0], shops[1]);
  const owners = await Promise.all(
    ["seller@mercur.dev", "kickz@mercur.dev"].map(async (email, i) => ({
      ...(await authenticate(email, password)),
      "x-seller-id": shops[i],
    })),
  );
  const ctxFrom = async (headers: Headers, sellerId: string, email: string) => {
    const { seller_member: membership } = await request(memberMe, 200, headers);
    const { data: members } = await native.graph({
      entity: "member",
      fields: ["id"],
      filters: { email },
    });
    assert.equal(members.length, 1);
    const memberId = (members[0] as Json).id;
    assert(typeof membership.id === "string" && typeof memberId === "string");
    const links = await sellerService.listSellerMembers({
      id: membership.id,
      member_id: memberId,
      seller_id: sellerId,
    });
    assert.equal(links.length, 1);
    assert(
      links[0].id === membership.id &&
        links[0].member_id === memberId &&
        links[0].seller_id === sellerId,
    );
    return {
      actorType: "member",
      sellerId,
      actorId: memberId as string,
      sellerMemberId: membership.id as string,
      permissionsEnforced: true,
      permissions: membership.permissions as Record<string, string | undefined>,
    };
  };
  const ownersCtx = await Promise.all(
    owners.map((headers, i) =>
      ctxFrom(headers, shops[i], i === 0 ? "seller@mercur.dev" : "kickz@mercur.dev"),
    ),
  );
  const original: {
    items: Json[];
    count: number;
    locationIds: Set<string>;
    physical: number;
    reserved: number;
    bytes: number;
    requests: number;
    elapsedMs: number;
  }[] = [];
  // Independent existing authenticated HTTP routes: counts and own stock only.
  for (let i = 0; i < shops.length; i++) {
    const start = now(),
      beforeCount = requestCount,
      beforeBytes = requestBytes;
    const locationResult = await request(
      "/vendor/stock-locations?limit=50&fields=id,name",
      200,
      owners[i],
    );
    const locationIds = new Set<string>(locationResult.stock_locations.map((row: Json) => row.id));
    assert(locationIds.size > 0);
    const items: Json[] = [];
    let count = 0;
    for (let offset = 0; offset < 2000; offset += 50) {
      const result = await request(
        `/vendor/inventory-items?limit=50&offset=${offset}&fields=id,sku,title,location_levels.id,location_levels.location_id,location_levels.stocked_quantity,location_levels.reserved_quantity`,
        200,
        owners[i],
      );
      count = result.count;
      assert(
        Number.isSafeInteger(count) && count >= 0 && count <= 2000,
        "Expected bounded disposable fixture",
      );
      items.push(...result.inventory_items);
      if (items.length >= count) break;
    }
    assert.equal(items.length, count);
    let physical = 0,
      reserved = 0;
    for (const item of items)
      for (const level of item.location_levels ?? [])
        if (locationIds.has(level.location_id)) {
          const p = Number(level.stocked_quantity),
            r = Number(level.reserved_quantity);
          assert(Number.isFinite(p) && p >= 0 && Number.isFinite(r) && r >= 0);
          physical += p;
          reserved += r;
        }
    original.push({
      items,
      count,
      locationIds,
      physical,
      reserved,
      bytes: requestBytes - beforeBytes,
      requests: requestCount - beforeCount,
      elapsedMs: Math.round((now() - start) * 100) / 100,
    });
  }
  if (labEnabled)
    console.log(
      "AGESTYLES_INVENTORY_LAB_FIXTURE " +
        JSON.stringify(
          original.map(({ count, physical, reserved }) => ({ count, physical, reserved })),
        ),
    );
  assert(
    original.every((row) => row.count >= 2 && row.physical >= 25),
    "Synthetic offer fixture required",
  );
  // Independent owner HTTP product detail, with IDs from the exact seller offer/inventory link.
  // Mercur's real fixture has no native inventory_item.variants relation on these items.
  const expectedNames: Map<
    string,
    { id: string; product: string; variant: string | null; thumbnail?: string | null }
  >[] = [];
  for (let i = 0; i < shops.length; i++) {
    const { data: offers } = await native.graph({
      entity: "offer",
      fields: ["seller_id", "variant_id", "product_id", "inventory_item_link.inventory_item_id"],
      filters: { seller_id: shops[i] },
    });
    const names = new Map<
      string,
      { id: string; product: string; variant: string | null; thumbnail?: string | null }
    >();
    for (const raw of offers) {
      const offer = raw as Json;
      assert.equal(offer.seller_id, shops[i]);
      const links = Array.isArray(offer.inventory_item_link)
        ? offer.inventory_item_link
        : [offer.inventory_item_link];
      assert.equal(links.length, 1);
      const itemId = links[0]?.inventory_item_id;
      assert(original[i].items.some((item) => item.id === itemId));
      assert(!names.has(itemId));
      const productResponse = await request(
        `/vendor/products/${offer.product_id}?fields=id,title,thumbnail,variants.id,variants.title`,
        200,
        owners[i],
      );
      const p = productResponse.product;
      assert.equal(p.id, offer.product_id);
      const variant = p.variants.find((v: Json) => v.id === offer.variant_id);
      assert(variant && typeof p.title === "string");
      names.set(itemId, {
        id: p.id,
        product: p.title,
        variant:
          !variant.title || /^default( variant| title)?$/i.test(variant.title)
            ? null
            : variant.title,
        thumbnail: p.thumbnail,
      });
    }
    assert.equal(names.size, 2, "Expected exact two-offer fixture");
    expectedNames.push(names);
  }
  const verifyNames = (
    rows: {
      inventoryItemId: string;
      name?: { id: string; product: string; variant: string | null; thumbnail?: string | null };
      fact: { productId?: string };
    }[],
    index: number,
  ) => {
    const expected = expectedNames[index];
    assert.equal(rows.length, expected.size);
    for (const row of rows) {
      const name = expected.get(row.inventoryItemId);
      assert(name && row.name);
      assert.equal(row.fact.productId, name.id);
      assert.equal(row.name.id, name.id);
      assert.equal(row.name.product, name.product);
      assert.equal(row.name.variant, name.variant);
      assert.equal(row.name.thumbnail ?? null, name.thumbnail ?? null);
    }
  };
  const sqlReports: Json[] = [];
  const sqlRead = async (
    label: string,
    ctx: Awaited<ReturnType<typeof ctxFrom>>,
    params: StockSqlQuery,
    explain = false,
  ) => {
    assert(sqlEnabled && sqlDb, "SQL prototype is disabled");
    const start = now();
    const out = await readSqlStock(ctx, ports.listSellerMembers, sqlDb, params, explain);
    sqlReports.push(
      out.complete
        ? {
            label,
            capability: "observed",
            complete: true,
            matchedRecords: out.matchedRecords,
            totals: out.totals,
            stockCounts: out.stockCounts,
            facets: out.facets,
            pageRecords: out.rows.length,
            elapsedMs: Math.round((now() - start) * 100) / 100,
            schema: out.schema,
            schemaEvidence: out.schemaEvidence,
            plan: out.plan,
          }
        : {
            label,
            capability: "negative",
            complete: false,
            partialReason: out.partialReason,
            schema: out.schema,
            ...("schemaCandidates" in out ? { schemaCandidates: out.schemaCandidates } : {}),
            ...("issues" in out ? { issues: out.issues } : {}),
          },
    );
    return out;
  };
  const sqlCheck = async (label: string, work: () => Promise<void>) => {
    if (!sqlEnabled) return;
    try {
      await work();
      sqlReports.push({ label, capability: "verified" });
    } catch (error) {
      sqlReports.push({
        label,
        capability: error instanceof assert.AssertionError ? "negative" : "error",
        check: "schema-or-parity",
      });
      throw error;
    }
  };
  const sqlQuery: StockSqlQuery = { stock: "all", offset: 0, limit: 40 };
  const orderStock = (rows: unknown[][]) =>
    rows.sort((a, b) => JSON.stringify(a.slice(0, 2)).localeCompare(JSON.stringify(b.slice(0, 2))));
  const compareStock = (
    out: Awaited<ReturnType<typeof sqlRead>>,
    graph: Awaited<ReturnType<typeof readInventoryPage>>,
  ) => {
    assert(out.complete, "SQL stock reader must be complete in fixture");
    assert(graph.complete);
    for (const field of [
      "physical",
      "reserved",
      "available",
      "unknown",
      "missingWarehouse",
    ] as const)
      assert.equal(out.totals[field], graph.totals[field]);
    assert.equal(out.matchedRecords, graph.matchedRecords);
    assert.deepEqual(out.stockCounts, graph.stockCounts);
    assert.deepEqual(out.facets, graph.facets);
    const direct = graph.groups
      .flatMap((g) => g.rows)
      .map((row) => [
        row.inventoryItemId,
        row.locationId ?? null,
        row.fact.warehouse,
        row.fact.physical,
        row.fact.reserved,
        row.fact.available,
      ]);
    const viaSql = out.rows.map((row) => [
      row.inventoryItemId,
      row.locationId ?? null,
      row.warehouse,
      row.physical,
      row.reserved,
      row.available,
    ]);
    assert.deepEqual(orderStock(viaSql), orderStock(direct));
    assert(out.rows.every((row) => !("name" in row) && !("price" in row)));
    assert(!("value" in out.totals));
  };
  const identityCheck = async (
    label: string,
    ctx: Awaited<ReturnType<typeof ctxFrom>>,
    index: number,
  ) => {
    if (!identityEnabled || !identityDb) return;
    const result = await probeInventorySqlIdentity(ctx, ports.listSellerMembers, identityDb);
    // Per-table log lines avoid truncated JSON; names/types only, no values or identifiers.
    if (label === "owner-1") {
      const tables = new Map<string, typeof result.metadata>();
      for (const column of result.metadata)
        tables.set(column.table_name, [...(tables.get(column.table_name) ?? []), column]);
      for (const [table, columns] of tables)
        console.log("AGESTYLES_INVENTORY_IDENTITY_SCHEMA " + JSON.stringify({ table, columns }));
    }
    if (result.capability !== "observed") {
      console.log(
        "AGESTYLES_INVENTORY_IDENTITY_EVIDENCE " +
          JSON.stringify({ label, capability: result.capability }),
      );
      assert.fail("Exact inventory relation schema not verified");
    }
    assert(result.complete);
    const rows = result.rows as Record<string, unknown>[];
    const ownIds = new Set(original[index].items.map((item) => item.id));
    const foreignIds = new Set(original[1 - index].items.map((item) => item.id));
    assert.equal(rows.length, ownIds.size);
    assert(rows.every((row) => ownIds.has(row.itemId) && !foreignIds.has(row.itemId)));
    if (label === "inventory") {
      assert(
        rows.every(
          (row) =>
            row.state === "masked" &&
            !Object.prototype.hasOwnProperty.call(row, "productId") &&
            !Object.prototype.hasOwnProperty.call(row, "offerSku"),
        ),
      );
    } else {
      assert.equal(rows.filter((row) => row.state === "offer").length, expectedNames[index].size);
      for (const row of rows) {
        const expected = expectedNames[index].get(row.itemId as string);
        if (!expected) continue;
        assert.equal(row.productId, expected.id);
        assert.equal(row.title, expected.product);
        assert.equal(row.thumbnail ?? null, expected.thumbnail ?? null);
        assert.equal(
          !row.variant || /^default( variant| title)?$/i.test(String(row.variant))
            ? null
            : row.variant,
          expected.variant,
        );
      }
    }
    console.log(
      "AGESTYLES_INVENTORY_IDENTITY_EVIDENCE " +
        JSON.stringify({
          label,
          capability: "verified-offer-links",
          schema: result.schema,
          items: rows.length,
          offered: rows.filter((row) => row.state === "offer").length,
          native: rows.filter((row) => row.state === "native").length,
          draftCapability: rows.some((row) => row.state === "native" && row.status === "draft")
            ? "observed"
            : "not-exercised",
          prices: "schema-only",
          masked: label === "inventory",
        }),
    );
  };
  const normalizePage = (page: unknown) =>
    JSON.parse(JSON.stringify(page), (_key, value) =>
      value === null && _key === "thumbnail" ? undefined : value,
    );
  const compareCompact = async (
    label: string,
    ctx: Awaited<ReturnType<typeof ctxFrom>>,
    params: InventoryPageQuery,
    expected: Awaited<ReturnType<typeof readInventoryPage>>,
    headers?: Headers,
  ) => {
    if (!compactEnabled || !compactDb) return;
    const result = await readCompactInventory(
      ctx,
      ports.listSellerMembers,
      compactDb,
      params,
      undefined,
      true,
    );
    assert(result.page.complete && result.exportRows);
    assert.deepEqual(
      normalizePage(result.page),
      normalizePage(expected),
      "Compact SQL vs exact Graph page " + label,
    );
    assert.equal(result.exportRows.length, expected.matchedRecords);
    if (params.offset === 0 && expected.nextOffset === null) {
      const canonical = (rows: { title: string; sku: string; fact: unknown }[]) =>
        rows
          .map((row) => JSON.stringify({ title: row.title, sku: row.sku, fact: row.fact }))
          .sort();
      assert.deepEqual(
        canonical(result.exportRows),
        canonical(expected.groups.flatMap((group) => group.rows)),
        label + " global export",
      );
    }
    if (headers) {
      const asOf = Date.now(),
        active = await readCompactInventory(
          ctx,
          ports.listSellerMembers,
          compactDb,
          { ...params, offset: 0, limit: 40 },
          asOf,
        );
      const qs = new URLSearchParams({
        from: new Date(asOf - 30 * 86400000).toISOString(),
        to: new Date(asOf).toISOString(),
        limit: "100",
      });
      const log = await request("/vendor/agestyles/inventory-movements?" + qs, 200, headers);
      assert.equal(
        log.inventory_movements.length,
        log.count,
        "Tiny fixture activity must be complete",
      );
      const moved = new Set(
        log.inventory_movements.map((r: Json) =>
          JSON.stringify([r.inventory_item_id, r.location_id]),
        ),
      );
      assert(
        active.page.groups
          .flatMap((g) => g.rows)
          .every(
            (row) =>
              row.fact.activity ===
              (moved.has(JSON.stringify([row.inventoryItemId, row.locationId ?? null]))
                ? "Con movimientos"
                : "Sin movimientos"),
          ),
      );
    }
    console.log(
      "AGESTYLES_INVENTORY_COMPACT_EVIDENCE " +
        JSON.stringify({
          label,
          matched: result.page.matchedRecords,
          groups: result.page.matchedGroups,
          exportRows: result.exportRows.length,
          ...result.diagnostic,
          activityChecked: !!headers,
        }),
    );
  };
  const labPath = "/vendor/agestyles/inventory-page-lab/v1";
  const labBody = { ...query, priceMode: "full", operation: "page" };
  const labOwner = async (
    index: number,
    ctx: Awaited<ReturnType<typeof ctxFrom>>,
    expected: Awaited<ReturnType<typeof readInventoryPage>>,
  ) => {
    if (!labEnabled) return;
    const response = await request(labPath, 200, owners[index], labBody, "POST");
    assert(
      response.complete &&
        response.priceSource === "verified" &&
        /^inv1:[0-9a-f]{64}$/.test(response.revision),
    );
    const norm = (value: unknown) =>
      JSON.parse(JSON.stringify(value), (key, v) =>
        key === "priceState" || (key === "thumbnail" && v === null) ? undefined : v,
      );
    assert.deepEqual(norm(response.page), norm(expected));
    const exp = await request(
      labPath,
      200,
      owners[index],
      { ...labBody, operation: "export", revision: response.revision },
      "POST",
    );
    assert(
      exp.export.selection === "global" &&
        exp.export.pricesIncluded &&
        exp.export.rows.length === expected.matchedRecords,
    );
    if (expected.nextOffset !== null) {
      const second = await request(
        labPath,
        200,
        owners[index],
        { ...labBody, offset: expected.nextOffset, revision: response.revision },
        "POST",
      );
      const oracle = await readInventoryPage(ctx, ports, { ...query, offset: expected.nextOffset });
      assert.deepEqual(norm(second.page), norm(oracle));
    }
    const other = await request(
      labPath,
      409,
      owners[1 - index],
      { ...labBody, revision: response.revision },
      "POST",
    );
    assert(other.code === "stale-revision" && !other.page && !other.export);
    const otherMembership = await (
      container.resolve("seller") as unknown as {
        listSellerMembers(filters: {
          seller_id: string;
          member_id: string;
        }): ReturnType<InventoryReaderPorts["listSellerMembers"]>;
      }
    ).listSellerMembers({
      seller_id: shops[1 - index],
      member_id: ctx.actorId,
    });
    if (otherMembership.length === 0) {
      const forged = await request(
        labPath,
        403,
        { ...owners[index], "x-seller-id": shops[1 - index] },
        labBody,
        "POST",
      );
      assert(!forged.page && !forged.export);
    }
    const malformed = await request(
      labPath,
      400,
      owners[index],
      { ...labBody, sellerId: shops[1 - index] },
      "POST",
    );
    assert(!malformed.page && !malformed.export);

    console.log(
      "AGESTYLES_INVENTORY_LAB_HTTP " +
        JSON.stringify({
          label: "owner-" + (index + 1),
          page: true,
          globalExport: exp.export.rows.length,
          crossRevisionDenied: true,
          priceSource: response.priceSource,
        }),
    );
  };
  const labRole = async (
    label: string,
    ctx: Awaited<ReturnType<typeof ctxFrom>>,
    headers: Headers,
  ) => {
    const allows = (key: string) =>
      ["view", "edit", "manage"].includes(ctx.permissions?.[key] ?? "");
    if (productLab && !(allows("products") && allows("offers") && allows("inventory_items"))) {
      const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
      assert(typeof key === "string" && key.startsWith("pk_"));
      const regions = await request("/store/regions?fields=id,currency_code", 200, {
        "x-publishable-api-key": key,
      });
      const eur = regions.regions.find((r: Json) => r.currency_code === "eur");
      assert(eur?.id);
      const denied = await request(
        "/vendor/agestyles/products/page?region_id=" + encodeURIComponent(eur.id) + "&limit=1",
        403,
        { ...headers, "x-publishable-api-key": key },
      );
      assert(!denied.page && !denied.rows);
      console.log("AGESTYLES_PRODUCT_LAB_MIXED_ROLE " + JSON.stringify({ label, denied: true }));
    }
    if (!labEnabled) return;
    if (!allows("inventory_items")) {
      const denied = await request(labPath, 403, headers, labBody, "POST");
      assert(!denied.page && !denied.export);
      return;
    }
    if (!allows("offers")) {
      const denied = await request(labPath, 403, headers, labBody, "POST");
      assert(!denied.page && !denied.export);
      const stockBody = { ...labBody, priceMode: "stock-only" };
      const stock = await request(labPath, 200, headers, stockBody, "POST");
      assert(
        stock.priceSource === "not-authorized" &&
          stock.page.groups
            .flatMap((g: Json) => g.rows)
            .every((r: Json) => !Object.prototype.hasOwnProperty.call(r.fact, "price")),
      );
      const exp = await request(
        labPath,
        200,
        headers,
        { ...stockBody, operation: "export", revision: stock.revision },
        "POST",
      );
      assert(
        exp.export.mode === "stock-only" &&
          !exp.export.pricesIncluded &&
          exp.export.rows.length === stock.page.matchedRecords,
      );
      await request(labPath, 403, headers, { ...stockBody, filters: { min: "0" } }, "POST");
      console.log(
        "AGESTYLES_INVENTORY_LAB_HTTP " +
          JSON.stringify({
            label,
            fullDenied: true,
            stockOnly: true,
            globalExport: exp.export.rows.length,
            priceFilterDenied: true,
          }),
      );
    } else {
      const full = await request(labPath, 200, headers, labBody, "POST");
      assert(full.complete && full.priceSource === "verified");
      console.log(
        "AGESTYLES_INVENTORY_LAB_HTTP " +
          JSON.stringify({ label, full: true, priceSource: full.priceSource }),
      );
    }
  };
  const reports: Json[] = [];
  const read = async (label: string, ctx: Awaited<ReturnType<typeof ctxFrom>>, q = query) => {
    const start = now(),
      before = traces.length;
    const result = await readInventoryPage(ctx, ports, q);
    reports.push({
      label,
      complete: result.complete,
      partialReason: result.partialReason ?? null,
      matchedGroups: result.matchedGroups,
      matchedRecords: result.matchedRecords,
      loadedRecords: result.loadedRecords,
      stockCounts: result.stockCounts,
      totals: result.totals,
      bytes: Buffer.byteLength(JSON.stringify(result)),
      graphCalls: traces.length - before,
      elapsedMs: Math.round((now() - start) * 100) / 100,
    });
    return result;
  };
  const memberships: { sellerId: string; email: string; owner: Headers }[] = [];
  const roleNames = [
    { role: SellerRole.INVENTORY_MANAGEMENT, label: "inventory" },
    { role: SellerRole.SUPPORT, label: "support" },
    { role: SellerRole.ACCOUNTING, label: "accounting" },
  ] as const;
  try {
    for (let i = 0; i < shops.length; i++) {
      const expected = original[i];
      const ctx = ownersCtx[i];
      const first = await read(`owner-${i + 1}`, ctx);
      // Compare data against old HTTP path, not a mock Graph fixture.
      assert.equal(first.complete, true, "Graph must establish complete source");
      assert.equal(first.totals.physical, expected.physical);
      assert.equal(first.totals.reserved, expected.reserved);
      assert(first.loadedRecords >= expected.count);
      assert.equal(first.groups.length, 1);
      const sku = i === 0 ? "AGESTYLES-LAB-A2-RESTOCK-01" : "AGESTYLES-LAB-B2-COMMON-02";
      const filtered = await read(`owner-${i + 1}-sku`, ctx, { ...query, q: "sku " + sku });
      assert(
        filtered.matchedRecords >= 1,
        "Exact fixture SKU must survive filtering before paging",
      );
      assert(
        filtered.groups
          .flatMap((g) => g.rows)
          .every(
            (row) =>
              row.sku === sku ||
              row.inventoryItemId === expected.items.find((item) => item.sku === sku)?.id,
          ),
      );
      if (first.nextOffset !== null) {
        const second = await read(`owner-${i + 1}-page2`, ctx, {
          ...query,
          offset: first.nextOffset,
        });
        assert.equal(second.matchedGroups, first.matchedGroups);
        assert.notEqual(second.groups[0]?.key, first.groups[0].key);
      }
      const all = await read(`owner-${i + 1}-all`, ctx, { ...query, limit: 40 });
      const ownIds = new Set(expected.items.map((row) => row.id));
      const foreignIds = new Set(original[1 - i].items.map((row) => row.id));
      const returned = all.groups.flatMap((g) => g.rows);
      verifyNames(returned, i);
      await labOwner(i, ctx, first);
      await compareCompact(`owner-${i + 1}-all`, ctx, { ...query, limit: 40 }, all, owners[i]);
      await compareCompact(`owner-${i + 1}-page`, ctx, query, first);
      await compareCompact(`owner-${i + 1}-sku`, ctx, { ...query, q: "sku " + sku }, filtered);
      if (compactEnabled && compactDb) {
        const filter = {
          ...query,
          filters: { warehouse: returned[0].fact.warehouse },
          stock: "empty" as const,
          facet: "size" as const,
          breakdown: "category" as const,
          limit: 40,
        };
        const expected = await readInventoryPage(ctx, ports, filter);
        await compareCompact(`owner-${i + 1}-filter`, ctx, filter, expected);
        await assert.rejects(
          readCompactInventory(
            { ...ctx, sellerId: shops[1 - i] },
            ports.listSellerMembers,
            compactDb,
            query,
          ),
          (error: unknown) =>
            error instanceof InventoryProjectionError && error.code === "forbidden",
        );
      }
      await identityCheck(`owner-${i + 1}`, ctx, i);
      if (identityEnabled && identityDb)
        await assert.rejects(
          probeInventorySqlIdentity(
            { ...ctx, sellerId: shops[1 - i] },
            ports.listSellerMembers,
            identityDb,
          ),
          (error: unknown) =>
            error instanceof InventoryProjectionError && error.code === "forbidden",
        );
      await sqlCheck(`owner-${i + 1}-verification`, async () => {
        const sql = await sqlRead(`owner-${i + 1}-stock`, ctx, sqlQuery, true);
        compareStock(sql, all);
        assert(sql.complete);
        assert(sql.schemaEvidence && sql.plan?.nodes.length);
        const sqlPage = await sqlRead(`owner-${i + 1}-page2`, ctx, {
          ...sqlQuery,
          offset: 1,
          limit: 1,
        });
        assert(sqlPage.complete);
        assert.equal(sqlPage.matchedRecords, sql.matchedRecords);
        assert.deepEqual(sqlPage.rows, sql.rows.slice(1, 2));
        const empty = await read(`owner-${i + 1}-empty`, ctx, {
          ...query,
          stock: "empty",
          limit: 40,
        });
        const sqlEmpty = await sqlRead(`owner-${i + 1}-empty`, ctx, {
          ...sqlQuery,
          stock: "empty",
        });
        compareStock(sqlEmpty, empty);
        const missing = await sqlRead(`owner-${i + 1}-warehouse-absent`, ctx, {
          ...sqlQuery,
          warehouse: "AG341-fixture-absent",
        });
        assert(missing.complete);
        assert.equal(missing.matchedRecords, 0);
        assert(missing.facets.some((f) => f.value === "AG341-fixture-absent" && f.count === 0));
        await assert.rejects(
          readSqlStock(
            { ...ctx, sellerId: shops[1 - i] },
            ports.listSellerMembers,
            sqlDb!,
            sqlQuery,
          ),
          (err: unknown) => err instanceof InventoryProjectionError && err.code === "forbidden",
        );
      });
      assert.equal(
        all.totals.products,
        new Set([...expectedNames[i].values()].map((name) => name.id)).size,
      );
      assert(
        returned.every(
          (row) => ownIds.has(row.inventoryItemId) && !foreignIds.has(row.inventoryItemId),
        ),
      );
      assert(returned.every((row) => !row.locationId || expected.locationIds.has(row.locationId)));
      const count = traces.length;
      await assert.rejects(
        readInventoryPage({ ...ctx, sellerId: shops[1 - i] }, ports, query),
        (err: unknown) => err instanceof InventoryProjectionError && err.code === "forbidden",
      );
      assert.equal(traces.length, count, "Wrong membership must fail before Graph");
    }
    // Real HTTP-created members and real API-resolved permissions, same fixture tenant.
    for (const { role, label } of roleNames) {
      const email = `inventory-reader-${label}+${randomUUID()}@agestyles.example`,
        pass = randomUUID();
      memberships.push({ sellerId: shops[0], email, owner: owners[0] });
      const { member_invite } = await request(
        `/vendor/sellers/${shops[0]}/members`,
        201,
        owners[0],
        { email, role_id: role },
        "POST",
      );
      assert(typeof member_invite?.token === "string");
      await request(
        "/vendor/members/invites/accept",
        200,
        await authenticate(email, pass, true),
        { invite_token: member_invite.token, first_name: "Inventory Reader Lab" },
        "POST",
      );
      const headers = { ...(await authenticate(email, pass)), "x-seller-id": shops[0] };
      const ctx = await ctxFrom(headers, shops[0], email);
      await labRole(label, ctx, headers);
      if (label === "accounting") {
        const count = traces.length;
        await assert.rejects(
          readInventoryPage(ctx, ports, query),
          (err: unknown) => err instanceof InventoryProjectionError && err.code === "forbidden",
        );
        assert.equal(traces.length, count);
        await sqlCheck(label, async () => {
          await assert.rejects(
            readSqlStock(ctx, ports.listSellerMembers, sqlDb!, sqlQuery),
            (err: unknown) => err instanceof InventoryProjectionError && err.code === "forbidden",
          );
          sqlReports.push({ label, denied: true });
        });
        if (identityEnabled && identityDb)
          await assert.rejects(
            probeInventorySqlIdentity(ctx, ports.listSellerMembers, identityDb),
            (error: unknown) =>
              error instanceof InventoryProjectionError && error.code === "forbidden",
          );
        if (compactEnabled && compactDb)
          await assert.rejects(
            readCompactInventory(ctx, ports.listSellerMembers, compactDb, query),
            (error: unknown) =>
              error instanceof InventoryProjectionError && error.code === "forbidden",
          );
        reports.push({ label, denied: true });
        continue;
      }
      const out = await read(label, ctx, { ...query, limit: 40 });
      assert.equal(out.complete, true);
      assert.equal(out.totals.physical, original[0].physical);
      await identityCheck(label, ctx, 0);
      await compareCompact(label, ctx, { ...query, limit: 40 }, out, headers);
      await sqlCheck(label, async () => {
        const sql = await sqlRead(label, ctx, sqlQuery);
        compareStock(sql, out);
      });
      if (label === "inventory") {
        assert(!Object.prototype.hasOwnProperty.call(out.totals, "value"));
        assert(
          out.groups
            .flatMap((g) => g.rows)
            .every(
              (row) =>
                !Object.prototype.hasOwnProperty.call(row.fact, "price") &&
                !row.fact.productId &&
                !row.name,
            ),
        );
      } else {
        assert(Object.prototype.hasOwnProperty.call(out.totals, "value"));
        verifyNames(
          out.groups.flatMap((g) => g.rows),
          0,
        );
      }
    }
  } finally {
    const cleanupFailures: string[] = [];
    const cleanupSeller = container.resolve("seller") as unknown as {
      listSellerMembers(filters: {
        seller_id: string;
        member_id: string;
      }): ReturnType<InventoryReaderPorts["listSellerMembers"]>;
    };
    for (const role of memberships) {
      try {
        // Resolve the exact created email and membership, even if /me or a later assertion failed.
        const { data } = await native.graph({
          entity: "member",
          fields: ["id"],
          filters: { email: role.email },
        });
        if (!data.length) continue;
        assert.equal(data.length, 1);
        const memberId = (data[0] as Json).id;
        assert(typeof memberId === "string");
        const links = await cleanupSeller.listSellerMembers({
          seller_id: role.sellerId,
          member_id: memberId,
        });
        if (!links.length) continue;
        assert.equal(links.length, 1);
        const link = links[0];
        assert(link.seller_id === role.sellerId && link.member_id === memberId);
        await request(
          `/vendor/sellers/${role.sellerId}/members/${link.id}`,
          200,
          role.owner,
          undefined,
          "DELETE",
        );
      } catch {
        cleanupFailures.push("membership");
      }
    }
    // Diagnostics are useful even if Graph validation throws: no identifiers or raw private data.
    console.log(
      "AGESTYLES_INVENTORY_READER_EVIDENCE " +
        JSON.stringify({
          existing: original.map(({ count, physical, reserved, bytes, requests, elapsedMs }) => ({
            count,
            physical,
            reserved,
            bytes,
            requests,
            elapsedMs,
          })),
          reports,
          traces,
          cleanupFailures: cleanupFailures.length,
        }),
    );
    if (sqlEnabled)
      console.log(
        "AGESTYLES_INVENTORY_SQL_EVIDENCE " +
          JSON.stringify({ reports: sqlReports, cleanupFailures: cleanupFailures.length }),
      );
    assert.equal(cleanupFailures.length, 0, "Temporary role cleanup failed");
  }
  if (compactEnabled && compactDb) await runInventoryCompactScale(compactDb);
}
