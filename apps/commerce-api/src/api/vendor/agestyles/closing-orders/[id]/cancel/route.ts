import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireOwnOrder, suspendedStore } from "../../../../../../lib/closing-orders";
import { cancelOrder } from "../../../../../../lib/order-cancel";

export const AUTHENTICATE = false;

export async function POST(
  req: AuthenticatedMedusaRequest<{ reason?: string }>,
  res: MedusaResponse,
) {
  const { sellerId } = await suspendedStore(req as AuthenticatedMedusaRequest, "manage");
  const orderId = req.params.id;
  await requireOwnOrder(req.scope, sellerId, orderId);
  const changed = await cancelOrder(req.scope, orderId, {
    id: sellerId,
    sellerId,
    reason: req.body?.reason,
  });
  res.json({ order_id: orderId, status: "canceled", changed });
}
