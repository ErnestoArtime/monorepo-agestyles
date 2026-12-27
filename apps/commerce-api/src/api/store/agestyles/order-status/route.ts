import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { customerTracking } from "../../../../lib/order-tracking";

export const AUTHENTICATE = true;

const MAX_ORDERS = 100;

/**
 * How far each of the customer's orders is, for the purchase history: Mercur's list does not say,
 * so every purchase read «En proceso» for ever (AG-200). Orders of someone else are left out.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context?.actor_id;
  if (!customerId)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Authentication is required.");
  const ids = String(req.query.ids ?? "")
    .split(",")
    .filter(Boolean);
  if (!ids.length || ids.length > MAX_ORDERS || ids.some((id) => !/^order_[A-Za-z0-9_]+$/.test(id)))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Pedidos no válidos.");
  const tracking = await customerTracking(req.scope, customerId, ids);
  res.json({
    orders: tracking.map(({ tracking: { order_id, status } }) => ({ id: order_id, status })),
  });
}
