import type {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { customerRecipient } from "../../../../lib/notifications";
import { parsePage } from "../../../../lib/review-rules";
import { publicReviews, saveReview } from "../../../../lib/reviews";
import { isSellerId } from "../../../../lib/store-info";

/** Public: average and reviews of a product (`product_id`) or a store (`seller_id`). AG-224. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { product_id: productId, seller_id: sellerId } = req.query;
  const page = parsePage(req.query as Record<string, unknown>);
  res.setHeader("cache-control", "public, max-age=30");
  if (typeof productId === "string" && /^prod_[A-Za-z0-9]+$/.test(productId))
    return res.json(await publicReviews(req.scope, "product", productId, page));
  if (isSellerId(sellerId))
    return res.json(await publicReviews(req.scope, "seller", sellerId, page));
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "Indica un producto o una tienda.");
}

/** Write or change the review of something from one's own delivered order. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ review: await saveReview(req.scope, customerRecipient(req).recipient_id, req.body) });
}
