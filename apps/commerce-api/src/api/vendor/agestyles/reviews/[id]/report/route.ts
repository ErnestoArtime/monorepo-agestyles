import type { MedusaResponse } from "@medusajs/framework/http";
import { reviewsSeller, type SellerRequest } from "../../../../../../lib/review-permissions";
import { reportReview } from "../../../../../../lib/reviews";

/** Ask the administration to look at a review; the store cannot hide it (AG-224). */
export async function POST(req: SellerRequest, res: MedusaResponse) {
  const { sellerId } = reviewsSeller(req, "edit");
  res.json({ review: await reportReview(req.scope, sellerId, req.params.id, req.body) });
}
