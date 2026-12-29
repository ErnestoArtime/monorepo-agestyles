import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { orderAsAdministrator } from "../../../../../../lib/admin-orders";
import { cancelOrder } from "../../../../../../lib/order-cancel";

/** Cancels any order. The reason is read by the store and the buyer, so here it is required. */
export async function POST(
  req: AuthenticatedMedusaRequest<{ reason?: string }>,
  res: MedusaResponse,
) {
  const { actorId, orderId } = await orderAsAdministrator(req);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!reason)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Escribe por qué cancelas el pedido.");
  const changed = await cancelOrder(req.scope, orderId, { id: actorId, reason });
  res.json({ order_id: orderId, status: "canceled", changed });
}
