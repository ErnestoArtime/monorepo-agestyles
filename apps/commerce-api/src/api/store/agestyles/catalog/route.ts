import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import { MedusaError } from "@medusajs/framework/utils";
import {
  loadSpecificationRules,
  specificationFacets,
} from "../../../../lib/catalog-specifications";
import { currentSales } from "../../../../lib/offer-discounts";
import { readPublicationEvidence } from "../../../../lib/product-publication";
import {
  catalogMaxAge,
  outfitProducts,
  resolveCatalogSearch,
  catalogWithSoldOut,
  parseCatalogQuery,
  queryCatalog,
} from "../../../../lib/storefront-catalog";
import { readHomeContent, readSellerHome } from "../../../../lib/storefront-home";
import { readRatings } from "../../../../lib/reviews";
import { restockService } from "../../../../lib/restock-alerts";
import { readSections } from "../../../../lib/store-sections";

/**
 * Tienda's catalog, paginated on the server (AG-34): only products that can be bought now,
 * with search, category, store (and its sections), price and colour filters, sorting and facets.
 * Inside a category, the filterable characteristics of its family are facets too (AG-124):
 * `specs` is a JSON object such as `{"Material":"Cuero"}`.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const regionId = typeof req.query.region_id === "string" ? req.query.region_id : "";
  const key = req.headers["x-publishable-api-key"];
  if (!regionId || typeof key !== "string") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "region_id and a publishable key are required.",
    );
  }
  const query = parseCatalogQuery(req.query as Record<string, unknown>);
  // A shared selection (AG-227): in the store's order, without what can no longer be bought.
  const selection = req.query.product_ids
    ? (await import("@agestyles/domain/product-selection")).parseSelectionIds(req.query.product_ids)
    : null;
  if (selection) query.product_ids = new Set(selection);
  // On a store's page its own featured products go first, and its sections filter.
  const sellerId =
    query.seller_id && /^sel_[A-Za-z0-9]+$/.test(query.seller_id) ? query.seller_id : null;
  // The buyer's favourites (AG-360): theirs stay on the list, marked, when they sell out.
  const saved = selection && !sellerId && req.query.sold_out === "1" ? selection : null;
  // If the list of kept products cannot be read, the catalog still shows what can be bought.
  const shown = saved
    ? new Map(saved.map((id) => [id, new Set<string | null>([null])]))
    : await restockService(req.scope)
        .watchScopes()
        .catch(() => new Map<string, Set<string | null>>());
  const [shownCards, home, sections] = await Promise.all([
    catalogWithSoldOut(
      regionId,
      key,
      shown,
      query.seller_id,
      () => currentSales(req.scope),
      () => readRatings(req.scope, "product"),
      selection && sellerId ? query : undefined,
      (ids) => readPublicationEvidence(req.scope, ids),
    ),
    sellerId ? readSellerHome(req.scope, sellerId) : readHomeContent(req.scope),
    sellerId && query.section ? readSections(req.scope, sellerId) : Promise.resolve([]),
  ]);
  const outfitFor =
    sellerId &&
    typeof req.query.outfit_for === "string" &&
    /^prod_[A-Za-z0-9]+$/.test(req.query.outfit_for)
      ? req.query.outfit_for
      : null;
  const outfit =
    outfitFor && sellerId ? outfitProducts(shownCards, outfitFor, sellerId) : undefined;
  const cards =
    (selection && !saved) || outfitFor
      ? shownCards.filter((card) => !card.sold_out)
      : [...shownCards];
  try {
    const dates = await req.scope
      .resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE)
      .catalogRestockDates(
        cards.map((card) => card.id),
        sellerId,
      );
    for (let i = 0; i < cards.length; i++) {
      const at = dates.get(cards[i]!.id);
      if (at) cards[i] = { ...cards[i]!, restocked_at: at };
    }
  } catch {
    if (query.sort === "newest") {
      res.setHeader("cache-control", "no-store");
      res
        .status(503)
        .json({ message: "No pudimos comprobar las fechas de reingreso. Reinténtalo." });
      return;
    }
  }
  if (query.section) {
    const section = sections.find((entry) => entry.id === query.section);
    query.product_ids = new Set(section?.product_ids ?? []);
  }
  const filters = (await loadSpecificationRules()).parseSpecificationFilters(req.query.specs);
  const search = resolveCatalogSearch(cards, query);
  const specifications = await specificationFacets(
    req.scope,
    search.filtered.map((card) => card.id),
    filters,
    Boolean(query.category_ids?.length),
  );
  if (specifications.matchingIds) query.specification_ids = specifications.matchingIds;
  const result = queryCatalog(cards, query, selection ?? home.featured_product_ids, search);
  if (query.sort === "newest" && result.publication_history_unavailable) {
    res.setHeader("cache-control", "no-store");
    res
      .status(503)
      .json({ message: "No pudimos comprobar las fechas de publicación. Reinténtalo." });
    return;
  }
  res.setHeader("cache-control", `public, max-age=${catalogMaxAge(regionId, key)}`);
  res.json({
    ...result,
    ...(outfit ? { outfit } : {}),
    facets: { ...result.facets, specifications: specifications.facets },
    specification_filters: filters,
  });
}
