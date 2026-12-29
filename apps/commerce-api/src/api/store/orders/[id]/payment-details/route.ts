import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { paymentForOrder } from "../../../../../lib/store-payment";

/** AG-257: how to pay one of the signed-in buyer's own orders. */
export const AUTHENTICATE = true;

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "private, no-store");
  res.json({
    payment: await paymentForOrder(req.scope, req.params.id, req.auth_context?.actor_id),
  });
}
