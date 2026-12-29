import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderAsAdministrator } from "../../../../../../lib/admin-orders";
import { voidOrderPayment } from "../../../../../../lib/order-payment-void";

/** Undoes a payment recorded or verified by mistake, with a reason. */
export async function POST(
  req: AuthenticatedMedusaRequest<{ reason?: string; payment_id?: string }>,
  res: MedusaResponse,
) {
  const { actorId, orderId } = await orderAsAdministrator(req);
  const { payment, changed } = await voidOrderPayment(req.scope, {
    orderId,
    paymentId: typeof req.body?.payment_id === "string" ? req.body.payment_id : undefined,
    reason: req.body?.reason as string,
    actor: { id: actorId },
  });
  res.json({ order_id: orderId, payment_id: payment.id, status: "voided", changed });
}
