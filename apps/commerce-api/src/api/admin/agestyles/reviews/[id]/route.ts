import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { moderateReview } from "../../../../../lib/reviews";

/** Hide a review or show it: `{ action: "hide" | "show", reason }` (AG-224). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({
    review: await moderateReview(req.scope, req.auth_context.actor_id, req.params.id, req.body),
  });
}
