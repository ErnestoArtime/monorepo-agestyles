import type { MedusaResponse } from "@medusajs/framework/http";
import { reviewsSeller, type SellerRequest } from "../../../../../../lib/review-permissions";
import { replyToReview } from "../../../../../../lib/reviews";

/** Answer a review, or correct the answer (AG-224). */
export async function POST(req: SellerRequest, res: MedusaResponse) {
  const { sellerId } = reviewsSeller(req, "edit");
  res.json({ review: await replyToReview(req.scope, sellerId, req.params.id, req.body) });
}
