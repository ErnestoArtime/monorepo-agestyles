/** Candidate-scoped private facts diagnostic; no route/import from runtime yet.
 * Preserve Medusa/Mercur shared price and stock arithmetic after independently scoping all IDs.
 */
import assert from "node:assert/strict";
import type { Compact } from "./seller-product-compact-probe";
import { readProductGraphPages, type ProductReadPort } from "./seller-product-graph-probe";
import {
  summarizeOffers,
  unpricedDraftStock,
  basePrice,
  type OfferPrice,
  type StockLevel,
} from "./product-sale-rules";
type Row = Record<string, unknown>;
type LinkPort = (input: {
  entity: string;
  fields: string[];
  filters: Record<string, unknown>;
}) => Promise<Row[]>;
type Rights = { price: boolean; stock: boolean };
const str = (v: unknown) => {
  assert(typeof v === "string" && v);
  return v;
};
const opt = (v: unknown) => (typeof v === "string" && v ? v : null);
const arr = (v: unknown) =>
  v === null || v === undefined ? [] : Array.isArray(v) ? (v as Row[]) : [v as Row];
const unique = (list: string[]) => [...new Set(list)].sort();
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
const priceFields = [
  "product_variant.price_set.id",
  "prices.id",
  "prices.amount",
  "prices.currency_code",
  "prices.min_quantity",
  "prices.max_quantity",
  "prices.price_rules.attribute",
  "prices.price_rules.value",
];
export async function readCandidatePrivateFacts(input: {
  sellerId: string;
  data: readonly Compact[];
  rights: Rights;
  port: ProductReadPort;
  links: LinkPort;
}) {
  const { sellerId, data, rights } = input;
  assert(sellerId && data.length <= 10000);
  const start = performance.now(),
    diag = { graphCalls: 0, graphBytes: 0, linkCalls: 0, linkBytes: 0 };
  const page: ProductReadPort = async (p) => {
    const r = await input.port(p);
    diag.graphCalls++;
    diag.graphBytes += bytes(r.data);
    return r;
  };
  const link: LinkPort = async (p) => {
    const r = await input.links(p);
    diag.linkCalls++;
    diag.linkBytes += bytes(r);
    assert(Array.isArray(r) && r.length <= 10000);
    return r;
  };
  const productIds = data.map((p) => p.id).sort(),
    byProduct = new Map(data.map((p) => [p.id, p]));
  assert(new Set(productIds).size === productIds.length);
  const byVariant = new Map<string, { product: Compact; variant: Compact["variants"][number] }>();
  for (const product of data)
    for (const variant of product.variants) {
      assert(!byVariant.has(variant.id));
      byVariant.set(variant.id, { product, variant });
    }
  assert(byVariant.size <= 60_000, "Private variant cap exceeded");
  const offers: Row[] = [],
    offerIds = new Set<string>(),
    offerVariants = new Set<string>();
  for (let i = 0; i < productIds.length; i += 100) {
    const ids = productIds.slice(i, i + 100),
      allowed = new Set(ids);
    const r = await readProductGraphPages(
      page,
      "offer",
      [
        "id",
        "seller_id",
        "product_id",
        "variant_id",
        "sku",
        ...(rights.price ? priceFields : []),
        ...(rights.stock ? ["inventory_item_link.inventory_item_id"] : []),
      ],
      { seller_id: sellerId, product_id: ids },
      100,
      2000,
    );
    assert(r.complete, "Incomplete scoped private offers");
    for (const row of r.data) {
      const id = str(row.id),
        v = str(row.variant_id),
        p = str(row.product_id),
        identity = byVariant.get(v);
      assert(
        row.seller_id === sellerId &&
          allowed.has(p) &&
          identity?.product.id === p &&
          identity.variant.offerCount === 1 &&
          opt(row.sku) === identity.variant.ownSku,
        "Foreign/ambiguous private offer",
      );
      assert(!offerIds.has(id) && !offerVariants.has(v), "Duplicate private offer");
      if (rights.price) {
        const prices = arr(row.prices).filter(Boolean) as unknown as OfferPrice[];
        const valid = prices.filter((p) => Boolean(basePrice([p])));
        assert(
          new Set(valid.map((p) => Number(p.amount))).size <= 1,
          "Conflicting private base prices",
        );
        const set = opt(
          ((row.product_variant as Row | undefined)?.price_set as Row | undefined)?.id,
        );
        assert(!valid.length || set, "Priced offer missing price set");
      }
      offerIds.add(id);
      offerVariants.add(v);
      offers.push(row);
    }
  }
  for (const [v, m] of byVariant)
    assert((m.variant.offerCount === 1) === offerVariants.has(v), "Missing/extra private offer");
  const nativeVariants: Row[] = [];
  const ownedLocations = new Set<string>();
  const ownItems = new Set<string>();
  const levelByItem = new Map<string, StockLevel[]>();
  const allOfferedItemIds: string[] = [];
  if (rights.stock && byVariant.size) {
    const locations = await link({
      entity: "stock_location_seller",
      fields: ["stock_location_id", "seller_id"],
      filters: { seller_id: sellerId },
    });
    for (const r of locations) {
      assert(r.seller_id === sellerId, "Foreign location relation");
      ownedLocations.add(str(r.stock_location_id));
    }
    assert(
      ownedLocations.size === locations.length && ownedLocations.size <= 1000,
      "Ambiguous seller locations",
    );
    // Draft inventory before first offer requires exact product assignment plus authorship.
    const drafts = data
      .filter(
        (p) => p.status === "draft" && p.authored && p.variants.some((v) => v.offerCount === 0),
      )
      .map((p) => p.id);
    const assigned = new Set<string>();
    for (let i = 0; i < drafts.length; i += 100) {
      const ids = drafts.slice(i, i + 100),
        allowed = new Set(ids);
      const rows = await link({
        entity: "product_seller",
        fields: ["seller_id", "product_id"],
        filters: { seller_id: sellerId, product_id: ids },
      });
      for (const r of rows) {
        const pid = str(r.product_id);
        assert(
          r.seller_id === sellerId && allowed.has(pid) && !assigned.has(pid),
          "Foreign/ambiguous draft assignment",
        );
        assigned.add(pid);
      }
    }
    const draftVariants = [...byVariant.entries()]
      .filter(([, m]) => assigned.has(m.product.id) && m.variant.offerCount === 0)
      .map(([id]) => id);
    for (let i = 0; i < draftVariants.length; i += 100) {
      const ids = draftVariants.slice(i, i + 100),
        allowed = new Set(ids);
      const r = await readProductGraphPages(
        page,
        "product_variant",
        ["id", "product_id", "sku", "product.status", "inventory_items.inventory_item_id"],
        { id: ids },
        100,
        2000,
      );
      assert(r.complete && r.data.length === ids.length, "Incomplete native draft variants");
      for (const row of r.data) {
        const id = str(row.id),
          pid = str(row.product_id),
          m = byVariant.get(id);
        assert(
          allowed.has(id) &&
            m?.product.id === pid &&
            m.product.authored &&
            m.product.status === "draft" &&
            m.variant.offerCount === 0 &&
            (row.product as Row)?.status === "draft" &&
            opt(row.sku) === m.variant.masterSku,
          "Foreign native draft variant",
        );
        nativeVariants.push(row);
      }
    }
    for (const o of offers)
      for (const l of arr(o.inventory_item_link)) allOfferedItemIds.push(str(l.inventory_item_id));
    const nativeItems = nativeVariants.flatMap((v) =>
      arr(v.inventory_items).map((l) => str(l.inventory_item_id)),
    );
    const candidateItems = unique([...allOfferedItemIds, ...nativeItems]);
    for (let i = 0; i < candidateItems.length; i += 100) {
      const ids = candidateItems.slice(i, i + 100),
        allowed = new Set(ids);
      const rows = await link({
        entity: "inventory_item_seller",
        fields: ["seller_id", "inventory_item_id"],
        filters: { seller_id: sellerId, inventory_item_id: ids },
      });
      for (const row of rows) {
        const id = str(row.inventory_item_id);
        assert(
          row.seller_id === sellerId && allowed.has(id) && !ownItems.has(id),
          "Foreign/ambiguous inventory ownership",
        );
        ownItems.add(id);
      }
    }
    // Legacy implicit offer stock reads are not permitted when linkage is not independently authorized.
    for (const id of allOfferedItemIds)
      assert(ownItems.has(id), "Offer inventory not owned by seller");
    const owned = [...ownItems].sort(),
      locationsIds = [...ownedLocations].sort();
    if (locationsIds.length)
      for (let i = 0; i < owned.length; i += 100) {
        const ids = owned.slice(i, i + 100),
          allowed = new Set(ids);
        const r = await readProductGraphPages(
          page,
          "inventory_level",
          ["id", "inventory_item_id", "location_id", "stocked_quantity", "reserved_quantity"],
          { inventory_item_id: ids, location_id: locationsIds },
          100,
          10000,
        );
        assert(r.complete, "Incomplete seller inventory levels");
        for (const row of r.data) {
          const item = str(row.inventory_item_id),
            location = str(row.location_id);
          assert(
            allowed.has(item) && ownedLocations.has(location),
            "Foreign level from scoped read",
          );
          const stock = Number(row.stocked_quantity),
            reserved = Number(row.reserved_quantity ?? 0);
          assert(
            Number.isSafeInteger(stock) &&
              Number.isSafeInteger(reserved) &&
              stock >= 0 &&
              reserved >= 0,
            "Invalid level quantities",
          );
          const existing = levelByItem.get(item) ?? [];
          assert(!existing.some((r) => r.location_id === location), "Duplicate inventory level");
          existing.push({
            location_id: location,
            stocked_quantity: stock,
            reserved_quantity: reserved,
          });
          levelByItem.set(item, existing);
        }
      }
  }
  const summarizeRows = offers.map((o) => ({
    product_id: str(o.product_id),
    variant_id: str(o.variant_id),
    sku: opt(o.sku),
    ...(rights.price
      ? { prices: o.prices as Parameters<typeof summarizeOffers>[0][number]["prices"] }
      : {}),
    ...(rights.stock
      ? {
          inventory_item_link: arr(o.inventory_item_link).map((l) => ({
            inventory_item: { location_levels: levelByItem.get(str(l.inventory_item_id)) ?? [] },
          })),
        }
      : {}),
  }));
  const offered = summarizeOffers(summarizeRows, ownedLocations);
  const drafts = rights.stock
    ? unpricedDraftStock(
        nativeVariants.map((v) => ({
          id: str(v.id),
          product_id: str(v.product_id),
          product: { status: "draft" },
          sku: opt(v.sku),
          inventory_items: arr(v.inventory_items).map((l) => ({
            inventory_item_id: str(l.inventory_item_id),
            inventory: { location_levels: levelByItem.get(str(l.inventory_item_id)) ?? [] },
          })),
        })),
        offerVariants,
        ownItems,
        ownedLocations,
      )
    : [];
  // Used only by full/stock readers; no price or stock field queried when absent permission.
  const ownGraph = offers.map((o) => ({
    id: o.id,
    seller_id: o.seller_id,
    product_id: o.product_id,
    variant_id: o.variant_id,
    sku: o.sku,
    ...(rights.price
      ? {
          priceSetId: opt(
            ((o.product_variant as Row | undefined)?.price_set as Row | undefined)?.id,
          ),
        }
      : {}),
  }));
  const rows = [...offered, ...drafts];
  assert(rows.every((r) => byProduct.has(r.product_id)));
  return {
    rows,
    ownGraph,
    nativeDraftVariantIds: new Set(drafts.map((r) => r.variant_id)),
    diagnostic: {
      ...diag,
      elapsedMs: performance.now() - start,
      rows: rows.length,
      resultBytes: bytes(rows),
      candidates: productIds.length,
      ownedLocations: ownedLocations.size,
      ownedItems: ownItems.size,
    },
  };
}
