import type { MedusaResponse } from "@medusajs/framework/http";
import { reviewsSeller, type SellerRequest } from "../../../../lib/review-permissions";
import { parsePage } from "../../../../lib/review-rules";
import { storeReviews } from "../../../../lib/reviews";

/** The store's reviews and its products' from its orders, the unanswered ones first (AG-224). */
export async function GET(req: SellerRequest, res: MedusaResponse) {
  const { sellerId, canEdit } = reviewsSeller(req);
  const page = parsePage(req.query as Record<string, unknown>);
  res.json({ ...(await storeReviews(req.scope, sellerId, page)), can_edit: canEdit });
}
