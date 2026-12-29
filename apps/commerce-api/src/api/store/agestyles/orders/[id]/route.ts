import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { buyerOrder } from "../../../../../lib/buyer-order";

export const AUTHENTICATE = true;

/** AG-255: what the signed-in buyer can do with their order. Another's does not exist for them. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context?.actor_id;
  if (!customerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Inicia sesión.");
  res.setHeader("cache-control", "private, no-store");
  res.json({ order: await buyerOrder(req.scope, customerId, req.params.id) });
}
