import { verifyCandidateNativeProduct } from "./verify-product-candidate-scope";
/** AG354 verified official draft first-entry fixture. Called inside AG331 isolated draft lifetime only. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { deleteInventoryItemWorkflow } from "@medusajs/medusa/core-flows";
import { InventoryProjectionError } from "../lib/inventory-page-rules";
import { probeSqlInventoryCommercial } from "../lib/inventory-sql-commercial";
import { readCompactInventory } from "../lib/inventory-compact-probe";
import { verifyNativeDraftProductProjection } from "../lib/seller-product-read-session";
import { readInventoryPage, type InventoryReaderPorts } from "../lib/inventory-page-reader";
import type { StockDatabase } from "../lib/inventory-sql-stock";
type Row = Record<string, any>;
type Headers = Record<string, string>;
type Shop = { sellerId: string; headers: Headers; f: { email: string } };
type Request = (path: string, headers: Headers, status?: number, body?: unknown) => Promise<Row>;
export async function verifyInventoryNativeDraft(
  container: ExecArgs["container"],
  request: Request,
  own: Shop,
  foreign: Shop,
  draftId: string,
  title: string,
  mark: string,
  trackItem: (id: string) => void,
) {
  if (process.env.AGESTYLES_INVENTORY_COMMERCIAL_PROBE !== "true") return;
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "15472");
  assert.equal(url.pathname, "/agestyles_mercur_lab");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, "http://127.0.0.1:19081");
  assert(title.startsWith("AG331 isolated draft ") && mark.startsWith(own.sellerId + ":"));
  const native = container.resolve(ContainerRegistrationKeys.QUERY);
  const graph = async (input: Parameters<InventoryReaderPorts["graph"]>[0]) =>
    (await native.graph(input as Parameters<typeof native.graph>[0])) as unknown as Awaited<
      ReturnType<InventoryReaderPorts["graph"]>
    >;
  const seller = container.resolve("seller") as unknown as Pick<
    InventoryReaderPorts,
    "listSellerMembers"
  >;
  const ports: InventoryReaderPorts = {
    graph,
    listSellerMembers: (f) => seller.listSellerMembers(f),
  };
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as StockDatabase;
  const verified = await native.graph({
    entity: "product",
    fields: ["id", "title", "status", "metadata", "variants.id"],
    filters: { id: draftId },
  });
  assert.equal(verified.data.length, 1);
  const p = verified.data[0] as Row;
  assert(
    p.id === draftId &&
      p.title === title &&
      p.status === "draft" &&
      p.metadata?.agestyles_request_id === mark &&
      p.variants?.length === 1,
  );
  const variantId = p.variants[0].id;
  assert(typeof variantId === "string");
  const ownOffers = await native.graph({
    entity: "offer",
    fields: ["id"],
    filters: { seller_id: own.sellerId, variant_id: variantId },
  });
  assert.equal(ownOffers.data.length, 0);
  const { stock_locations } = await request(
    "/vendor/stock-locations?fields=id,name&limit=50",
    own.headers,
  );
  assert.equal(stock_locations.length, 1);
  const locationId = stock_locations[0].id;
  assert(typeof locationId === "string");
  const context = async (shop: Shop) => {
    const { seller_member: me } = await request(
      "/vendor/members/me?fields=id,is_owner,permissions",
      shop.headers,
    );
    assert(me?.is_owner && typeof me.id === "string");
    const { data } = await native.graph({
      entity: "member",
      fields: ["id"],
      filters: { email: shop.f.email },
    });
    assert.equal(data.length, 1);
    const memberId = String(data[0].id);
    const ownership = await seller.listSellerMembers({
      id: me.id,
      seller_id: shop.sellerId,
      member_id: memberId,
    });
    assert.equal(ownership.length, 1);
    assert.equal(ownership[0].member_id, memberId);
    return {
      actorType: "member",
      actorId: memberId,
      sellerId: shop.sellerId,
      sellerMemberId: me.id,
      permissionsEnforced: true,
      permissions: me.permissions,
    };
  };
  const ctx = await context(own),
    foreignCtx = await context(foreign);
  const movePath = "/vendor/agestyles/inventory-movements",
    attempt = randomUUID(),
    undo = randomUUID();
  const locate = async () => {
    const { data } = await native.graph({
      entity: "product_variant",
      fields: ["id", "product_id", "inventory_items.inventory_item_id"],
      filters: { id: variantId },
    });
    assert.equal(data.length, 1);
    const v = data[0] as Row;
    assert.equal(v.product_id, draftId);
    const links = v.inventory_items ?? [];
    assert(Array.isArray(links) && links.length <= 1);
    const itemId = links[0]?.inventory_item_id;
    if (!itemId) return undefined;
    const { data: owners } = await native.graph({
      entity: "inventory_item_seller",
      fields: ["seller_id", "inventory_item_id"],
      filters: { inventory_item_id: itemId },
    });
    assert(owners.every((row) => row.seller_id === own.sellerId));
    if (!owners.length) return undefined;
    assert.equal(owners.length, 1);
    const { inventory_levels } = await request(
      "/vendor/inventory-items/" +
        itemId +
        "/location-levels?fields=location_id,stocked_quantity,reserved_quantity",
      own.headers,
    );
    assert(inventory_levels.every((row: Row) => row.location_id === locationId));
    const level = inventory_levels[0];
    return { itemId, level };
  };
  const labPath = "/vendor/agestyles/inventory-page-lab/v1";
  const labBody = { priceMode: "full", q: title, limit: 1, activity: true };
  let labRevision: { revision: string; asOf: number } | undefined;
  const initial = await locate();
  assert(!initial?.level, "Synthetic draft must not have prior stock");
  const exactBody = {
    first_entry: true,
    variant_id: variantId,
    location_id: locationId,
    quantity: 3,
    request_id: attempt,
    reason: "AG354 synthetic first entry",
  };
  const send = async (path: string, body: unknown) => {
    try {
      return await request(path, own.headers, 201, body);
    } catch (error) {
      if (
        error instanceof TypeError ||
        (error instanceof DOMException && error.name === "TimeoutError")
      )
        return request(path, own.headers, 201, body);
      throw error;
    }
  };
  try {
    const first = await send(movePath, exactBody);
    const repeated = await send(movePath, exactBody);
    assert.equal(
      first.inventory_movement.id,
      repeated.inventory_movement.id,
      "Same receipt cannot count twice",
    );
    const stored = await locate();
    assert(stored?.level);
    const { itemId, level } = stored;
    trackItem(itemId);
    assert.equal(itemId, first.inventory_movement.inventory_item_id);
    assert.equal(Number(level.stocked_quantity), 3);
    assert.equal(Number(level.reserved_quantity), 0);
    const asOf = Date.now(),
      result = await probeSqlInventoryCommercial(ctx, ports.listSellerMembers, db, itemId, asOf);
    const identity = result.identity as Row;
    assert.equal(identity.state, "native");
    assert.equal(identity.productId, draftId);
    assert.equal(identity.variantId, variantId);
    assert.equal(identity.status, "draft");
    assert.equal(result.price, null);
    assert.equal(result.priceRows?.length, 0);
    assert.deepEqual(result.activity, [locationId]);
    const attributeExpected = process.env.AGESTYLES_INVENTORY_COMMERCIAL_PROBE === "true";
    const { data: attributeProducts } = await native.graph({
      entity: "product",
      fields: [
        "id",
        "product_attribute_values.id",
        "product_attribute_values.name",
        "product_attribute_values.attribute.name",
      ],
      filters: { id: draftId },
    });
    assert.equal(attributeProducts.length, 1);
    const values = (attributeProducts[0] as Row).product_attribute_values ?? [];
    const normalize = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort();
    assert.deepEqual(
      normalize((result.attrs ?? []).map((a) => [a.id, a.name, a.attribute_name])),
      normalize(values.map((a: Row) => [a.id, a.name, a.attribute?.name])),
    );
    if (attributeExpected)
      assert(
        (result.attrs ?? []).some((a) => a.name === "AG354Lab" && a.attribute_name === "Marca"),
      );
    const legacy = await request("/vendor/agestyles/discounts", own.headers);
    const summaries = legacy.offers.filter((row: Row) => row.variant_id === variantId);
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].product_id, draftId);
    assert.equal(summaries[0].price, null);
    assert.equal(summaries[0].available, 3);
    await verifyCandidateNativeProduct(container, {
      sellerId: own.sellerId,
      draftId,
      variantId,
      expectedUnits: 3,
    });
    if (process.env.AGESTYLES_PRODUCT_DIRECT_PROBE === "true") {
      const productDb = container.resolve(
        ContainerRegistrationKeys.PG_CONNECTION,
      ) as unknown as Parameters<typeof verifyNativeDraftProductProjection>[0];
      const proof = await verifyNativeDraftProductProjection(
        productDb,
        own.sellerId,
        draftId,
        variantId,
        summaries[0],
        3,
      );
      console.log("AGESTYLES_PRODUCT_NATIVE_DRAFT " + JSON.stringify(proof));
    }
    const q = {
      q: "",
      filters: {},
      stock: "all" as const,
      facet: "warehouse" as const,
      breakdown: "warehouse" as const,
      offset: 0,
      limit: 40,
    };
    const projected = await readInventoryPage(ctx, ports, q);
    assert(projected.complete);
    const row = projected.groups.flatMap((g) => g.rows).find((r) => r.inventoryItemId === itemId);
    assert(
      row &&
        row.fact.productId === draftId &&
        row.fact.physical === 3 &&
        row.fact.available === 3 &&
        row.name?.product === title &&
        row.fact.status === "Borrador" &&
        (!attributeExpected || row.fact.brand === "AG354Lab"),
    );
    if (process.env.AGESTYLES_INVENTORY_COMPACT_PROBE === "true") {
      const compact = await readCompactInventory(
        ctx,
        ports.listSellerMembers,
        db,
        q,
        undefined,
        true,
      );
      const norm = (page: unknown) =>
        JSON.parse(JSON.stringify(page), (key, value) =>
          key === "thumbnail" && value === null ? undefined : value,
        );
      assert.deepEqual(norm(compact.page), norm(projected));
      const selected = compact.exportRows?.find((row) => row.inventoryItemId === itemId);
      assert(
        selected &&
          selected.fact.productId === draftId &&
          selected.fact.physical === 3 &&
          selected.fact.brand === "AG354Lab" &&
          "price" in selected.fact &&
          selected.fact.price === null,
      );
      const active = await readCompactInventory(ctx, ports.listSellerMembers, db, q, asOf, true);
      assert.equal(
        active.exportRows?.find((row) => row.inventoryItemId === itemId)?.fact.activity,
        "Con movimientos",
      );
      console.log(
        "AGESTYLES_INVENTORY_COMPACT_DRAFT " +
          JSON.stringify({
            verified: true,
            physical: 3,
            unpriced: true,
            brand: true,
            activity: true,
            globalExport: compact.exportRows?.length,
            ...compact.diagnostic,
          }),
      );
    }
    if (process.env.AGESTYLES_INVENTORY_PAGE_HTTP_PROBE === "true") {
      const page = await request(labPath, own.headers, 200, labBody);
      const row = page.page.groups
        .flatMap((g: Row) => g.rows)
        .find((r: Row) => r.inventoryItemId === itemId);
      assert(
        page.priceSource === "verified" &&
          row?.priceState === "verified-absence" &&
          row.fact.price === null &&
          row.fact.physical === 3 &&
          row.fact.brand === "AG354Lab" &&
          row.fact.activity === "Con movimientos",
      );
      assert(typeof page.revision === "string" && typeof page.asOf === "number");
      labRevision = { revision: page.revision, asOf: page.asOf };
      const exportPage = await request(labPath, own.headers, 200, {
        ...labBody,
        ...labRevision,
        operation: "export",
      });
      assert(
        exportPage.export.pricesIncluded &&
          exportPage.export.rows.length === 1 &&
          exportPage.export.rows[0].priceState === "verified-absence",
      );
    }
    if (process.env.AGESTYLES_PRODUCT_LAB_HTTP === "true") {
      const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
      assert(typeof key === "string" && key.startsWith("pk_"));
      const regions = await request(
        "/store/regions?fields=id,currency_code",
        { "x-publishable-api-key": key },
        200,
      );
      const eur = regions.regions.find((r: Row) => r.currency_code === "eur");
      assert(eur?.id);
      const params = new URLSearchParams({ region_id: eur.id, status: "draft", q: title });
      const page = await request(
        "/vendor/agestyles/products/page?" + params,
        { ...own.headers, "x-publishable-api-key": key },
        200,
      );
      const row = page.page.rows.find((r: Row) => r.product.id === draftId);
      assert(
        row &&
          row.available === 3 &&
          row.price === null &&
          row.sharePrice === null &&
          row.variantStock[0].available === 3 &&
          row.product.variants[0].id === variantId,
      );
      console.log(
        "AGESTYLES_PRODUCT_LAB_NATIVE_DRAFT " +
          JSON.stringify({ verified: true, available: 3, unpriced: true }),
      );
    }
    const params = new URLSearchParams({
      inventory_item_id: itemId,
      from: new Date(asOf - 30 * 86400000).toISOString(),
      to: new Date(asOf).toISOString(),
      limit: "100",
    });
    const movements = await request(movePath + "?" + params, own.headers);
    assert.equal(movements.count, 1);
    assert.deepEqual(
      [...new Set(movements.inventory_movements.map((r: Row) => r.location_id))],
      result.activity,
    );
    await assert.rejects(
      probeSqlInventoryCommercial(foreignCtx, ports.listSellerMembers, db, itemId, asOf),
      (error: unknown) => error instanceof InventoryProjectionError && error.code === "forbidden",
    );
    console.log(
      "AGESTYLES_INVENTORY_DRAFT_EVIDENCE " +
        JSON.stringify({
          native: true,
          attributes: result.attrs?.length,
          brandVerified: attributeExpected,
          unpriced: true,
          physical: 3,
          available: 3,
          activityLocations: 1,
          legacySummary: true,
          sharedGraph: true,
          foreignDenied: true,
          idempotent: true,
        }),
    );
  } finally {
    // If the first HTTP answer was lost, identify the exact native item via variant and ownership.
    // Revert only its expected three synthetic units, never a foreign item or an unknown quantity.
    const stored = await locate();
    if (stored?.itemId) trackItem(stored.itemId);
    if (stored?.level) {
      const stock = Number(stored.level.stocked_quantity),
        reserved = Number(stored.level.reserved_quantity);
      assert(reserved === 0 && (stock === 0 || stock === 3), "Refuse unexpected stock cleanup");
      if (stock === 3)
        await send(movePath, {
          inventory_item_id: stored.itemId,
          location_id: locationId,
          type: "baja",
          quantity: 3,
          request_id: undo,
          reason: "AG354 disposable cleanup",
        });
      const zero = await locate();
      assert(
        zero?.level &&
          Number(zero.level.stocked_quantity) === 0 &&
          Number(zero.level.reserved_quantity) === 0,
      );
    }
    if (labRevision) {
      const stale = await request(labPath, own.headers, 409, {
        ...labBody,
        ...labRevision,
        operation: "export",
      });
      assert(stale.code === "stale-revision" && !stale.export && !stale.page);
      const updated = await request(labPath, own.headers, 200, labBody);
      const row = updated.page.groups
        .flatMap((g: Row) => g.rows)
        .find((r: Row) => r.name?.id === draftId);
      assert(
        updated.revision !== labRevision.revision &&
          row?.fact.physical === 0 &&
          row.fact.price === null,
      );
      console.log(
        "AGESTYLES_INVENTORY_LAB_MUTATION " +
          JSON.stringify({
            stale409: true,
            exportRefused: true,
            refreshZero: true,
            unpriced: true,
          }),
      );
    }
    console.log("AGESTYLES_INVENTORY_DRAFT_ZERO_CLEANUP " + JSON.stringify({ verified: true }));
  }
}

/** Called only after the parent fixture's verified product deletion. Any retained native zero item
 * must be independently confirmed orphaned before the official inventory deletion workflow. */
export async function verifyInventoryDraftItemCleanup(
  container: ExecArgs["container"],
  own: Shop,
  itemId: string,
) {
  if (process.env.AGESTYLES_INVENTORY_COMMERCIAL_PROBE !== "true") return;
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "15472");
  assert.equal(url.pathname, "/agestyles_mercur_lab");
  const native = container.resolve(ContainerRegistrationKeys.QUERY);
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as StockDatabase;
  const read = async () =>
    db.transaction(async (tx) => {
      await tx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const { rows } = await tx.raw(
        `select
   (select count(*) from public.inventory_item where id=:item and deleted_at is null) as item,
   (select count(*) from public.inventory_inventory_item_seller_seller where inventory_item_id=:item and deleted_at is null) as owners,
   (select count(*) from public.inventory_inventory_item_seller_seller where inventory_item_id=:item and seller_id=:seller and deleted_at is null) as own,
   (select count(*) from public.offer_inventory_item where inventory_item_id=:item and deleted_at is null) as offers,
   (select count(*) from public.product_variant_inventory_item where inventory_item_id=:item and deleted_at is null) as variants,
   (select count(*) from public.inventory_level where inventory_item_id=:item and deleted_at is null and (stocked_quantity is null or reserved_quantity is null or stocked_quantity<>0 or reserved_quantity<>0)) as nonzero`,
        { item: itemId, seller: own.sellerId },
      );
      assert.equal(rows.length, 1);
      return Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, Number(v)]));
    });
  const before = await read();
  assert(before.item <= 1 && before.offers === 0 && before.variants === 0 && before.nonzero === 0);
  if (before.item === 1) {
    assert(
      before.owners === 1 && before.own === 1,
      "Refuse deletion of any item not verified owned only by A2",
    );
    const exact = await native.graph({
      entity: "inventory_item",
      fields: [
        "id",
        "variants.id",
        "location_levels.stocked_quantity",
        "location_levels.reserved_quantity",
      ],
      filters: { id: itemId },
    });
    assert.equal(exact.data.length, 1);
    const item = exact.data[0] as Row;
    assert(
      item.id === itemId &&
        (item.variants ?? []).length === 0 &&
        (item.location_levels ?? []).every(
          (level: Row) =>
            Number(level.stocked_quantity) === 0 && Number(level.reserved_quantity) === 0,
        ),
    );
    await deleteInventoryItemWorkflow(container).run({ input: [itemId] });
  }
  const after = await read();
  assert.equal(after.item, 0);
  assert.equal(after.owners, 0);
  assert.equal(after.offers, 0);
  assert.equal(after.variants, 0);
  assert.equal(after.nonzero, 0);
  console.log(
    "AGESTYLES_INVENTORY_DRAFT_ITEM_CLEANUP " +
      JSON.stringify({ verified: true, retainedOrphanRemoved: before.item === 1 }),
  );
}
