import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { publicDiscounts } from "../../../../lib/offer-discounts";

/** Sales running now and quantity prices of a product, or of the offers in a cart (AG-225). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const productId = text(req.query.product_id);
  const offerIds = text(req.query.offer_ids).split(",").filter(Boolean);
  if (!productId && (!offerIds.length || offerIds.length > 100)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Indica el producto o las ofertas.");
  }
  res.setHeader("cache-control", "no-store");
  res.json({
    now: new Date().toISOString(),
    discounts: await publicDiscounts(
      req.scope,
      productId ? { product_id: productId } : { id: offerIds },
    ),
  });
}
