import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor, requireOrderManager } from "../../../../../../lib/order-actor";
import { voidOrderPayment } from "../../../../../../lib/order-payment-void";

type Body = { reason?: string; payment_id?: string };

/** Whoever runs the store undoes a payment recorded by mistake, with a reason (AG-251). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, memberId } = orderActor(req, "view");
  await requireOrderManager(req.scope, sellerId, memberId, "anular cobros");
  const body = (req.body ?? {}) as Body;
  const { payment, changed } = await voidOrderPayment(req.scope, {
    orderId: req.params.id,
    paymentId: typeof body.payment_id === "string" ? body.payment_id : undefined,
    reason: body.reason as string,
    actor: { id: memberId, sellerId },
  });
  res.json({ order_id: req.params.id, payment_id: payment.id, status: "voided", changed });
}
