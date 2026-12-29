import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { cancelOrder } from "../../../../../../lib/order-cancel";

export const AUTHENTICATE = true;

/**
 * AG-255: the buyer cancels their own order while they have not sent a proof and the store has not
 * started preparing it. A second tap answers the same. Without a session there is no proof of
 * whose order it is, so a guest asks the store.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context?.actor_id;
  if (!customerId || req.auth_context?.actor_type !== "customer")
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Inicia sesión.");
  const changed = await cancelOrder(req.scope, req.params.id, {
    id: customerId,
    customerId,
    reason: (req.body as { reason?: string } | undefined)?.reason,
  });
  res.json({ canceled: true, changed });
}
