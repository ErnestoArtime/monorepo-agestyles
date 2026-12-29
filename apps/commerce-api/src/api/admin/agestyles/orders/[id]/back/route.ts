import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { orderAsAdministrator } from "../../../../../../lib/admin-orders";
import { stepBackOrder } from "../../../../../../lib/order-stage-back";

/** Takes a parcel back one stage, also when it was already delivered. */
export async function POST(
  req: AuthenticatedMedusaRequest<{ fulfillment_id?: unknown; from?: unknown }>,
  res: MedusaResponse,
) {
  const { actorId, orderId } = await orderAsAdministrator(req);
  const { fulfillment_id: fulfillmentId, from } = req.body ?? {};
  if (typeof fulfillmentId !== "string" || !fulfillmentId)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Indica qué entrega quieres corregir.");
  const result = await stepBackOrder(req.scope, {
    orderId,
    fulfillmentId,
    from,
    actor: { id: actorId, marketplace: true },
  });
  res.json({ order_id: orderId, ...result });
}
