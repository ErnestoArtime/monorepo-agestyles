import { verifyCandidatePriceContext } from "./verify-product-candidate-scope";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  Modules,
  PriceListStatus,
  PriceListType,
} from "@medusajs/framework/utils";
import {
  createRegionsWorkflow,
  createTaxRegionsWorkflow,
  deletePriceListsWorkflow,
  deleteRegionsWorkflow,
  deleteTaxRegionsWorkflow,
} from "@medusajs/medusa/core-flows";
import { createSellerPriceListsWorkflow, updateOffersWorkflow } from "@mercurjs/core/workflows";
import { readInventoryPage, type InventoryReaderPorts } from "../lib/inventory-page-reader";
import verifyFavoriteProductFilter from "./verify-favorite-product-filter";
import { probeSqlInventoryCommercial } from "../lib/inventory-sql-commercial";
import type { StockDatabase } from "../lib/inventory-sql-stock";
import { readCompactInventory } from "../lib/inventory-compact-probe";
import {
  readDirectPublicOffers,
  compareDirectPublicOffers,
} from "../lib/seller-product-direct-probe";

const BASE = "http://127.0.0.1:19081";
const WIDE = "+in_stock,+calculated_price,*seller";
const NARROW =
  "id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock";
type Price = {
  id?: string;
  amount: number | string;
  currency_code: string;
  min_quantity?: number | null;
  max_quantity?: number | null;
  price_rules?: { attribute: string; value: string }[];
};
type PublicOffer = {
  id: string;
  product_id: string;
  variant_id: string;
  seller_id: string;
  seller?: { id?: string; name?: string } | null;
  product_variant?: { price_set?: { id?: string } } | null;
  prices?: Price[] | null;
  calculated_price?: {
    calculated_amount?: number | string;
    original_amount?: number | string;
    currency_code?: string;
  } | null;
  inventory_quantity?: number;
  in_stock?: boolean;
};
type FixtureOffer = {
  id: string;
  sku: string;
  variant_id: string;
  seller_id: string;
  prices: Price[];
};
type Region = {
  id: string;
  currency_code: string;
  countries?: { iso_2: string }[];
};

const stable = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, stable((v as Record<string, unknown>)[k])]),
        )
      : v;
const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(stable(v)))
    .digest("hex");
function contract(o: PublicOffer) {
  return {
    id: o.id,
    product_id: o.product_id,
    variant_id: o.variant_id,
    seller_id: o.seller_id,
    seller: o.seller == null ? o.seller : { id: o.seller.id, name: o.seller.name },
    price_set_id: o.product_variant?.price_set?.id,
    in_stock: o.in_stock,
    inventory_quantity: o.inventory_quantity,
    calculated_price: o.calculated_price,
    prices: o.prices?.map(({ amount, currency_code, min_quantity }) => ({
      amount,
      currency_code,
      min_quantity,
    })),
  };
}
function priceInput(p: Price) {
  assert(p.id, "Existing synthetic price identity required");
  return {
    id: p.id,
    amount: Number(p.amount),
    currency_code: p.currency_code,
    ...(p.min_quantity != null ? { min_quantity: p.min_quantity } : {}),
    ...(p.max_quantity != null ? { max_quantity: p.max_quantity } : {}),
    rules: Object.fromEntries(
      (p.price_rules ?? []).map(({ attribute, value }) => [attribute, value]),
    ),
  };
}

export default async function verifyOfferProjectionContext(execArgs: ExecArgs) {
  const { container } = execArgs;
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true", "Only disposable CI data");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, BASE, "Only the disposable API");
  const db = new URL(process.env.DATABASE_URL || "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  assert(key?.startsWith("pk_"), "Disposable publishable key required");
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data: rawOffers } = await query.graph({
    entity: "offer",
    fields: [
      "id",
      "sku",
      "variant_id",
      "seller_id",
      "prices.id",
      "prices.amount",
      "prices.currency_code",
      "prices.min_quantity",
      "prices.max_quantity",
      "prices.price_rules.attribute",
      "prices.price_rules.value",
    ],
    filters: {
      sku: [
        "AGESTYLES-LAB-A2-COMMON-01",
        "AGESTYLES-LAB-A2-RESTOCK-01",
        "AGESTYLES-LAB-B2-COMMON-01",
      ],
    },
  });
  const offers = rawOffers as unknown as FixtureOffer[];
  const target = offers.find((o) => o.sku === "AGESTYLES-LAB-A2-COMMON-01");
  const soldOut = offers.find((o) => o.sku === "AGESTYLES-LAB-A2-RESTOCK-01");
  const other = offers.find((o) => o.sku === "AGESTYLES-LAB-B2-COMMON-01");
  assert(
    target &&
      soldOut &&
      other &&
      target.seller_id === soldOut.seller_id &&
      target.seller_id !== other.seller_id,
    "Exact multi-store fixture required",
  );
  const { data: rawSeller } = await query.graph({
    entity: "seller",
    fields: ["id", "handle", "metadata"],
    filters: { id: target.seller_id },
  });
  const seller = rawSeller[0] as unknown as { handle?: string; metadata?: Record<string, unknown> };
  assert.equal(seller.handle, "agestyles-lab-a2");
  assert.equal(seller.metadata?.agestyles_lab_fixture, "multi-store-v1");
  assert(target.prices?.length === 1, "Expected the original fixture's sole EUR base price");
  assert.equal(target.prices[0]?.currency_code, "eur");
  assert.equal(Number(target.prices[0]?.amount), 49);
  assert(target.prices[0]?.min_quantity == null, "Unexpected original ladder");
  const original = target.prices.map(priceInput);
  const { data: members } = await query.graph({
    entity: "member",
    fields: ["id"],
    filters: { email: "seller@mercur.dev" },
  });
  assert(members[0]?.id, "Fixture owner member required");

  async function read(regionId: string, offerId: string, fields: string) {
    const qs = new URLSearchParams({ region_id: regionId, id: offerId, limit: "10", fields });
    const response = await fetch(BASE + "/store/offers?" + qs, {
      headers: { "x-publishable-api-key": key! },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    assert(response.ok, "Disposable public offer GET HTTP " + response.status);
    const raw = Buffer.from(await response.arrayBuffer());
    const body = JSON.parse(raw.toString("utf8")) as { offers?: PublicOffer[] };
    assert(
      body.offers?.length === 1 && body.offers[0]?.id === offerId,
      "Exact one-offer fixture required",
    );
    return { offer: body.offers[0]!, bytes: raw.length };
  }
  // Preserve raw price ordering and compare full computed prices/inventory, not only cheaper price.
  const evidence: { label: string; hash: string; wideBytes: number; narrowBytes: number }[] = [];
  async function compare(
    label: string,
    regionId: string,
    offerId: string,
    expected: {
      currency: string;
      amount?: number;
      stock: boolean;
      ladder?: boolean;
      before?: number;
      noPrice?: boolean;
    },
  ) {
    const valid = (o: PublicOffer) => {
      const amountOk =
        expected.amount === undefined
          ? !expected.noPrice || o.calculated_price == null
          : o.calculated_price?.currency_code === expected.currency &&
            Number(o.calculated_price?.calculated_amount) === expected.amount;
      return (
        amountOk &&
        o.in_stock === expected.stock &&
        (!expected.ladder ||
          !!o.prices?.some(
            (p) => p.currency_code === expected.currency && Number(p.min_quantity) === 3,
          )) &&
        (expected.before === undefined ||
          Number(o.calculated_price?.original_amount) === expected.before)
      );
    };
    let wide = await read(regionId, offerId, WIDE);
    // Bounded wait only for publication of synthetic workflow updates, not for parity failures.
    for (let attempt = 0; attempt < 5 && !valid(wide.offer); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      wide = await read(regionId, offerId, WIDE);
    }
    assert(valid(wide.offer), "Wide fixture not in expected pricing/stock state: " + label);
    assert(typeof wide.offer.in_stock === "boolean", "Computed stock must be boolean");
    assert(Number.isFinite(wide.offer.inventory_quantity), "Computed available quantity required");
    assert(wide.offer.product_variant?.price_set?.id, "Price set dependency required");
    const narrow = await read(regionId, offerId, NARROW);
    assert.equal(
      hash(contract(wide.offer)),
      hash(contract(narrow.offer)),
      "Projection changed public contract: " + label,
    );
    if (process.env.AGESTYLES_PRODUCT_DIRECT_PROBE === "true") {
      const direct = await readDirectPublicOffers(container, key!, regionId, wide.offer.seller_id, [
        wide.offer.product_id,
      ]);
      const selected = direct.rows.filter((o) => o.id === offerId);
      const checked = compareDirectPublicOffers(selected, [
        wide.offer as unknown as Record<string, unknown>,
      ]);
      console.log(
        "AGESTYLES_PRODUCT_DIRECT_PRICE " +
          JSON.stringify({
            label,
            currency: direct.currency,
            elapsedMs: direct.elapsedMs,
            contextMs: direct.contextMs,
            graphCalls: direct.graphCalls,
            graphBytes: direct.graphBytes,
            enrichCalls: direct.enrichCalls,
            enrichMs: direct.enrichMs,
            ...checked,
          }),
      );
    }
    evidence.push({
      label,
      hash: hash(contract(wide.offer)),
      wideBytes: wide.bytes,
      narrowBytes: narrow.bytes,
    });
  }

  const regionService = container.resolve(Modules.REGION);
  const regions = (await regionService.listRegions(
    {},
    { relations: ["countries"] },
  )) as unknown as Region[];
  const eur = regions.find((r) => r.currency_code === "eur");
  assert(eur?.id, "EUR region required");
  let usd = regions.find((r) => r.currency_code === "usd");
  let createdRegionId: string | undefined;
  let createdTaxRegionId: string | undefined;
  let priceListIds: string[] = [];
  let pricesTouched = false;
  let favoriteProbeFailure: { error: unknown } | undefined;
  try {
    if (!usd) {
      assert(
        !regions.some((r) => r.countries?.some((c) => c.iso_2 === "us")),
        "US already assigned to another fixture region",
      );
      const tax = container.resolve(Modules.TAX);
      const taxRegions = await tax.listTaxRegions();
      if (!taxRegions.some((r) => r.country_code === "us")) {
        const created = await createTaxRegionsWorkflow(container).run({
          input: [{ country_code: "us", provider_id: "tp_system" }],
        });
        createdTaxRegionId = created.result[0]?.id;
        assert(createdTaxRegionId, "Synthetic US tax region not created");
      }
      const created = await createRegionsWorkflow(container).run({
        input: {
          regions: [
            {
              name: "AgeStyles projection lab USD",
              currency_code: "usd",
              countries: ["us"],
              payment_providers: ["pp_system_default"],
            },
          ],
        },
      });
      usd = created.result[0] as unknown as Region;
      createdRegionId = usd?.id;
      assert(createdRegionId, "Synthetic USD region not created");
    }
    assert(usd?.id);

    // Preserve the existing EUR price ID and offer_id rules while adding only synthetic USD base/tier.
    pricesTouched = true;
    await updateOffersWorkflow(container).run({
      input: {
        offers: [
          {
            id: target.id,
            prices: [
              ...original,
              { amount: 40, currency_code: "usd" },
              { amount: 36, currency_code: "usd", min_quantity: 3 },
            ],
          },
        ],
        updated_by: members[0]!.id,
      } as never,
    });
    await compare("EUR base unaffected", eur.id, target.id, {
      currency: "eur",
      amount: 49,
      stock: true,
    });
    await compare("USD base + quantity ladder", usd.id, target.id, {
      currency: "usd",
      amount: 40,
      stock: true,
      ladder: true,
    });
    // Optional coordinated AG340 probe only: reuse the exact paid-price context before any sale.
    // A failed probe still passes through the outer restoration, including the USD region.
    if (process.env.AGESTYLES_FAVORITE_FILTER_PROBE === "true") {
      try {
        await verifyFavoriteProductFilter(execArgs, {
          variantId: target.variant_id,
          regions: [
            { id: eur.id, currency: "eur", amount: 49 },
            { id: usd.id, currency: "usd", amount: 40 },
          ],
        });
      } catch (error) {
        // Keep the failure for the caller, but let the existing cleanup and re-read prove restoration.
        favoriteProbeFailure = { error };
      }
    }
    // Read-only verification of the actual private USD base price while the same fixture is active.
    // Reuse the existing price lifecycle/finally; do not create a second fixture or write stock.
    const sellerModule = container.resolve("seller") as unknown as {
      listSellerMembers(filters: Record<string, unknown>): Promise<
        {
          id: string;
          seller_id: string;
          member_id: string;
          is_owner: boolean;
        }[]
      >;
    };
    const memberId = members[0]!.id;
    const owned = await sellerModule.listSellerMembers({
      seller_id: target.seller_id,
      member_id: memberId,
    });
    assert.equal(owned.length, 1);
    assert(
      owned[0].is_owner &&
        owned[0].seller_id === target.seller_id &&
        owned[0].member_id === memberId,
    );
    const { data: linked } = await query.graph({
      entity: "offer",
      fields: [
        "id",
        "seller_id",
        "variant_id",
        "product_id",
        "sku",
        "inventory_item_link.inventory_item_id",
      ],
      filters: { id: target.id, seller_id: target.seller_id },
    });
    assert.equal(linked.length, 1);
    const own = linked[0] as unknown as {
      id: string;
      seller_id: string;
      variant_id: string;
      product_id: string;
      sku: string;
      inventory_item_link: { inventory_item_id: string } | { inventory_item_id: string }[];
    };
    assert(
      own.id === target.id &&
        own.seller_id === target.seller_id &&
        own.variant_id === target.variant_id &&
        own.sku === target.sku,
    );
    const links = Array.isArray(own.inventory_item_link)
      ? own.inventory_item_link
      : [own.inventory_item_link];
    assert.equal(links.length, 1);
    assert(typeof links[0]?.inventory_item_id === "string");
    const itemId = links[0].inventory_item_id;
    const ports: InventoryReaderPorts = {
      listSellerMembers: (filters) => sellerModule.listSellerMembers(filters),
      graph: async (input) =>
        (await query.graph(input as Parameters<typeof query.graph>[0])) as unknown as Awaited<
          ReturnType<InventoryReaderPorts["graph"]>
        >,
    };
    const inventoryContext = {
      actorType: "member",
      actorId: memberId,
      sellerId: target.seller_id,
      sellerMemberId: owned[0].id,
      permissionsEnforced: true,
      permissions: { inventory_items: "view", products: "view", offers: "view" },
    };
    const inventoryQuery = {
      q: "sku " + target.sku,
      filters: {},
      stock: "all" as const,
      facet: "warehouse" as const,
      breakdown: "warehouse" as const,
      offset: 0,
      limit: 40,
    };
    const priced = await readInventoryPage(inventoryContext, ports, inventoryQuery);
    assert.equal(priced.complete, true, "Private inventory price source must be complete");
    const pricedRows = priced.groups.flatMap((g) => g.rows);
    assert(
      pricedRows.length > 0 &&
        pricedRows.every(
          (row) =>
            row.inventoryItemId === itemId &&
            row.fact.productId === own.product_id &&
            "price" in row.fact &&
            row.fact.price === 40,
        ),
    );
    assert(priced.totals.physical > 0);
    assert("value" in priced.totals);
    assert.equal(priced.totals.value, priced.totals.physical * 40);
    const foreign = await readInventoryPage(inventoryContext, ports, {
      ...inventoryQuery,
      q: "sku " + other.sku,
    });
    assert.equal(foreign.matchedRecords, 0);
    // The fixture owner is deliberately restricted to test the projection boundary; actual role
    // enforcement is already independently verified via HTTP in verify-inventory-reader.
    const masked = await readInventoryPage(
      { ...inventoryContext, permissions: { inventory_items: "view" } },
      ports,
      { ...inventoryQuery, q: "" },
    );
    const maskedRows = masked.groups
      .flatMap((g) => g.rows)
      .filter((row) => row.inventoryItemId === itemId);
    assert(
      maskedRows.length > 0 &&
        maskedRows.every(
          (row) => !Object.prototype.hasOwnProperty.call(row.fact, "price") && !row.name,
        ),
    );
    assert(!Object.prototype.hasOwnProperty.call(masked.totals, "value"));
    console.log(
      "AGESTYLES_INVENTORY_PRICE_EVIDENCE " +
        JSON.stringify({
          complete: priced.complete,
          physical: priced.totals.physical,
          baseUsd: 40,
          value: priced.totals.value,
          rows: pricedRows.length,
          foreignMatched: foreign.matchedRecords,
          masked: true,
          ladderIgnored: true,
        }),
    );
    const inventoryCommercialProbe = async (label: string) => {
      if (process.env.AGESTYLES_INVENTORY_COMMERCIAL_PROBE !== "true") return;
      const dbConn = container.resolve(
        ContainerRegistrationKeys.PG_CONNECTION,
      ) as unknown as StockDatabase;
      const asOf = Date.now();
      const fact = await probeSqlInventoryCommercial(
        inventoryContext,
        ports.listSellerMembers,
        dbConn,
        itemId,
        asOf,
      );
      assert.equal(fact.price, 40);
      const identity = fact.identity as Record<string, unknown>;
      assert.equal(identity.productId, own.product_id);
      assert.equal(identity.variantId, own.variant_id);
      const { data: current } = await query.graph({
        entity: "offer",
        fields: [
          "id",
          "prices.id",
          "prices.amount",
          "prices.currency_code",
          "prices.min_quantity",
          "prices.max_quantity",
          "prices.price_rules.attribute",
          "prices.price_rules.value",
        ],
        filters: { id: target.id, seller_id: target.seller_id },
      });
      assert.equal(current.length, 1);
      const normalized = (rows: Record<string, unknown>[]) =>
        rows
          .map((row) => ({
            id: row.id,
            amount: Number(row.amount),
            currency_code: row.currency_code,
            min_quantity: row.min_quantity == null ? null : Number(row.min_quantity),
            max_quantity: row.max_quantity == null ? null : Number(row.max_quantity),
            rules: (Array.isArray(row.price_rules) ? row.price_rules : [])
              .map((rule) => [rule.attribute, rule.value])
              .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
          }))
          .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      assert.deepEqual(
        normalized(fact.priceRows ?? []),
        normalized((current[0] as unknown as { prices: Record<string, unknown>[] }).prices),
      );
      const { data: products } = await query.graph({
        entity: "product",
        fields: [
          "id",
          "categories.id",
          "categories.name",
          "product_attribute_values.id",
          "product_attribute_values.name",
          "product_attribute_values.attribute.name",
        ],
        filters: { id: own.product_id },
      });
      assert.equal(products.length, 1);
      const p = products[0] as unknown as {
        categories?: { id: string; name: string }[];
        product_attribute_values?: { id: string; name: string; attribute?: { name: string } }[];
      };
      const order = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort();
      assert.deepEqual(
        order((fact.attrs ?? []).map((row) => [row.id, row.name, row.attribute_name])),
        order(
          (p.product_attribute_values ?? []).map((row) => [row.id, row.name, row.attribute?.name]),
        ),
      );
      assert.deepEqual(
        order((fact.categories ?? []).map((row) => [row.id, row.name])),
        order((p.categories ?? []).map((row) => [row.id, row.name])),
      );
      const { catalogIndex } = await import("@agestyles/domain/inventory-analysis");
      const sku = typeof identity.variantSku === "string" ? identity.variantSku : undefined;
      const sqlFacts = catalogIndex(
        [
          {
            id: own.product_id,
            title: String(identity.title),
            thumbnail: identity.thumbnail as string | null,
            status: String(identity.status),
            variants: [{ id: own.variant_id, title: String(identity.variant ?? ""), sku }],
            categories: (fact.categories ?? []).map((row) => ({ name: String(row.name) })),
            product_attribute_values: (fact.attrs ?? []).map((row) => ({
              name: String(row.name),
              attribute: { name: String(row.attribute_name) },
            })),
          },
        ],
        [
          {
            product_id: own.product_id,
            variant_id: own.variant_id,
            sku: own.sku,
            price: fact.price ?? null,
            currency_code: "usd",
            available: null,
          },
        ],
      )({
        id: itemId,
        variants: [
          {
            id: own.variant_id,
            title: String(identity.variant ?? ""),
            sku,
            product: { id: own.product_id },
          },
        ],
      });
      for (const row of pricedRows)
        for (const dim of [
          "kind",
          "size",
          "brand",
          "color",
          "category",
          "status",
          "price",
        ] as const)
          assert.equal(
            (row.fact as Record<string, unknown>)[dim],
            sqlFacts.fields[dim],
            dim + " differs from shared Inventory",
          );
      const noPrivate = await probeSqlInventoryCommercial(
        { ...inventoryContext, permissions: { inventory_items: "view" } },
        ports.listSellerMembers,
        dbConn,
        itemId,
        asOf,
      );
      assert(
        !Object.prototype.hasOwnProperty.call(noPrivate, "priceRows") &&
          !Object.prototype.hasOwnProperty.call(noPrivate, "attrs") &&
          !noPrivate.identity,
      );
      if (process.env.AGESTYLES_INVENTORY_COMPACT_PROBE === "true") {
        const compact = await readCompactInventory(
          inventoryContext,
          ports.listSellerMembers,
          dbConn,
          inventoryQuery,
          undefined,
          true,
        );
        const norm = (page: unknown) =>
          JSON.parse(JSON.stringify(page), (key, value) =>
            key === "thumbnail" && value === null ? undefined : value,
          );
        assert.deepEqual(norm(compact.page), norm(priced));
        assert.equal(compact.exportRows?.length, priced.matchedRecords);
        console.log(
          "AGESTYLES_INVENTORY_COMPACT_PRICE " +
            JSON.stringify({
              label,
              baseUsd: 40,
              matched: compact.page.matchedRecords,
              ...compact.diagnostic,
            }),
        );
      }
      console.log(
        "AGESTYLES_INVENTORY_COMMERCIAL_EVIDENCE " +
          JSON.stringify({
            label,
            baseUsd: fact.price,
            priceRows: fact.priceRows?.length,
            attributes: fact.attrs?.length,
            categories: fact.categories?.length,
            activityLocations: fact.activity.length,
            factsMatch: true,
            masked: true,
            actualAttributesExercised: (fact.attrs?.length ?? 0) > 0,
          }),
      );
    };
    await inventoryCommercialProbe("USD base and ladder");
    await verifyCandidatePriceContext(container, {
      sellerId: target.seller_id,
      variantId: target.variant_id,
      regionId: usd.id,
      expectedBase: 40,
      expectedPublic: 40,
      activeSale: false,
    });
    await compare("EUR zero stock", eur.id, soldOut.id, {
      currency: "eur",
      amount: 51,
      stock: false,
    });
    await compare("EUR unaffected other seller", eur.id, other.id, {
      currency: "eur",
      amount: 49,
      stock: true,
    });
    // The other seller has no USD fixture price. Do not invent one or claim it is purchasable.
    await compare("USD other-seller price absence", usd.id, other.id, {
      currency: "usd",
      stock: true,
      noPrice: true,
    });

    const created = await createSellerPriceListsWorkflow(container).run({
      input: {
        seller_id: target.seller_id,
        price_lists_data: [
          {
            title: "AgeStyles projection lab sale",
            description: "Disposable CI only",
            type: PriceListType.SALE,
            status: PriceListStatus.ACTIVE,
            starts_at: new Date(Date.now() - 60_000).toISOString(),
            ends_at: new Date(Date.now() + 600_000).toISOString(),
            prices: [
              {
                variant_id: target.variant_id,
                amount: 35,
                currency_code: "usd",
                rules: { offer_id: target.id },
              },
            ],
          },
        ],
      } as never,
    });
    priceListIds = created.result.map((row) => row.id);
    assert.equal(priceListIds.length, 1, "Expected one synthetic USD sale");
    await compare("USD sale + tier", usd.id, target.id, {
      currency: "usd",
      amount: 35,
      before: 40,
      stock: true,
      ladder: true,
    });
    await inventoryCommercialProbe("USD active sale retains base");
    await verifyCandidatePriceContext(container, {
      sellerId: target.seller_id,
      variantId: target.variant_id,
      regionId: usd.id,
      expectedBase: 40,
      expectedPublic: 35,
      activeSale: true,
    });
    await compare("EUR unchanged during USD sale", eur.id, target.id, {
      currency: "eur",
      amount: 49,
      stock: true,
    });
    await compare("EUR other seller unaffected by sale", eur.id, other.id, {
      currency: "eur",
      amount: 49,
      stock: true,
    });
  } finally {
    const failures: string[] = [];
    const restore = async (label: string, work: () => Promise<unknown>) => {
      try {
        await work();
      } catch {
        failures.push(label);
      }
    };
    if (priceListIds.length)
      await restore("sale", () =>
        deletePriceListsWorkflow(container).run({ input: { ids: priceListIds } }),
      );
    if (pricesTouched)
      await restore("prices", () =>
        updateOffersWorkflow(container).run({
          input: {
            offers: [{ id: target.id, prices: original }],
            updated_by: members[0]!.id,
          } as never,
        }),
      );
    if (createdRegionId)
      await restore("region", () =>
        deleteRegionsWorkflow(container).run({ input: { ids: [createdRegionId!] } }),
      );
    if (createdTaxRegionId)
      await restore("tax region", () =>
        deleteTaxRegionsWorkflow(container).run({ input: { ids: [createdTaxRegionId!] } }),
      );
    assert.equal(failures.length, 0, "Disposable fixture cleanup failed: " + failures.join(", "));
  }
  // Re-read original price IDs/rules to prove the synthetic price and ladder were removed.
  const { data: restored } = await query.graph({
    entity: "offer",
    fields: [
      "id",
      "prices.id",
      "prices.amount",
      "prices.currency_code",
      "prices.min_quantity",
      "prices.max_quantity",
      "prices.price_rules.attribute",
      "prices.price_rules.value",
    ],
    filters: { id: target.id },
  });
  const restoredPrices = (restored[0] as unknown as { prices?: Price[] })?.prices?.map(priceInput);
  assert.equal(
    hash(restoredPrices),
    hash(original),
    "Original fixture prices and IDs were not restored",
  );
  // Re-read the original EUR offer after restoration in the same disposable API.
  await compare("restored EUR base", eur.id, target.id, {
    currency: "eur",
    amount: 49,
    stock: true,
  });
  if (process.env.AGESTYLES_FAVORITE_FILTER_PROBE === "true") {
    if (createdRegionId) {
      const restoredRegions = await regionService.listRegions({});
      assert(
        !restoredRegions.some((region) => region.id === createdRegionId),
        "USD fixture region remained",
      );
    }
    if (createdTaxRegionId) {
      const restoredTax = await container.resolve(Modules.TAX).listTaxRegions();
      assert(
        !restoredTax.some((region) => region.id === createdTaxRegionId),
        "US fixture tax region remained",
      );
    }
    console.log("AG340_AG320_RESTORATION_VERIFIED");
    if (favoriteProbeFailure) throw favoriteProbeFailure.error;
  }
  console.log(
    JSON.stringify(
      {
        evidence,
        limitations:
          "Pinned createOffersWorkflow rejects missing inventory links; stock helper returns boolean/0 for no links. No corruption created. All changes restored in disposable database only.",
      },
      null,
      2,
    ),
  );
  console.log("PASS: USD/ladder/sale/zero stock/ownership public projection contracts");
}
