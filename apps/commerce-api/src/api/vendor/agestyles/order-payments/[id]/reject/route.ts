import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../../../lib/order-actor";
import { rejectStorePayment } from "../../../../../../lib/order-payment-review";

/** Whoever may record a payment may also say that it did not arrive, with a reason (AG-251). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, memberId } = orderActor(req, "edit");
  const { payment, changed } = await rejectStorePayment(req.scope, {
    sellerId,
    memberId,
    paymentId: req.params.id,
    reason: (req.body as { reason?: unknown } | undefined)?.reason,
  });
  res.json({ order_id: payment.order_id, status: payment.status, changed });
}
