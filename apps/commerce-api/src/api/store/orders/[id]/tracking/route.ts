import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { customerTracking } from "../../../../../lib/order-tracking";

/**
 * Buyer read of the line-level tracking of one of their own orders.
 *
 * Medusa already records fulfillments, fulfillment items and tracking labels.
 * This route projects them per purchased line and scopes the read to the
 * authenticated customer: an order that belongs to someone else is reported as
 * not found, exactly like an unknown id.
 */

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context?.actor_id;
  if (!actorId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Authentication is required.");
  }
  const [tracking] = await customerTracking(req.scope, actorId, req.params.id);
  if (!tracking) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${req.params.id} was not found.`);
  }
  res.json({ tracking });
}
