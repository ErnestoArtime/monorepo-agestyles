import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { currentSales } from "../../../../lib/offer-discounts";
import { readPublicationEvidence } from "../../../../lib/product-publication";
import { readRatings } from "../../../../lib/reviews";
import { catalogIndex, catalogMaxAge } from "../../../../lib/storefront-catalog";
import { readHomeContent, readSellerHome } from "../../../../lib/storefront-home";
import { readSections } from "../../../../lib/store-sections";

/**
 * Tienda's home (AG-34): active banners and the featured products that can be bought now.
 * With `seller_id`, the content of that store's own page (only its products).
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
  const sellerId =
    typeof req.query.seller_id === "string" && /^sel_[A-Za-z0-9]+$/.test(req.query.seller_id)
      ? req.query.seller_id
      : null;
  const [home, cards, sections] = await Promise.all([
    sellerId ? readSellerHome(req.scope, sellerId) : readHomeContent(req.scope),
    catalogIndex(
      regionId,
      key,
      () => currentSales(req.scope),
      () => readRatings(req.scope, "product"),
      (ids) => readPublicationEvidence(req.scope, ids),
    ),
    sellerId ? readSections(req.scope, sellerId) : Promise.resolve([]),
  ]);
  const byId = new Map(
    cards
      .filter((card) => !sellerId || card.sellers.some((seller) => seller.id === sellerId))
      .map((card) => [card.id, card]),
  );
  res.setHeader("cache-control", `public, max-age=${catalogMaxAge(regionId, key)}`);
  res.json({
    banners: home.banners.filter((banner) => banner.active),
    featured: home.featured_product_ids.map((id) => byId.get(id)).filter(Boolean),
    // A store's sections with at least one product that can be bought now.
    sections: sections
      .filter((section) => section.product_ids.some((id) => byId.has(id)))
      .map((section) => ({ id: section.id, name: section.name })),
  });
}
