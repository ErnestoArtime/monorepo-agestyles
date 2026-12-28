import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { customerRecipient } from "../../../../../../lib/notifications";
import { orderReviews } from "../../../../../../lib/reviews";

/** What the signed-in customer can review of one of their orders, and what they wrote (AG-224). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "no-store");
  res.json(await orderReviews(req.scope, customerRecipient(req).recipient_id, req.params.id));
}
