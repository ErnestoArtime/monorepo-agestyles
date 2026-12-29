import type { ManualPaymentsService } from "@agestyles/manual-payments";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "./notifications";
import { withOrderLock } from "./order-lock";
import { parseReason } from "./order-reason";

/** Who voids it. `sellerId` limits it to that store's orders; without it, the administration. */
export type VoidActor = { id: string; sellerId?: string };

type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

/**
 * AG-251: undoes a payment recorded or verified by mistake, or whose money went back. The payment
 * stays with its reason, who voided it and when; the order goes back to «por cobrar» and can be
 * collected again or canceled. The caller checks that the person may do it. `changed` is false
 * when it was already voided.
 */
export async function voidOrderPayment(
  scope: MedusaContainer,
  input: { orderId: string; paymentId?: string; reason: string; actor: VoidActor },
) {
  const { orderId, paymentId, actor } = input;
  const reason = parseReason(input.reason);
  if (!reason)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Escribe por qué anulas el cobro.");
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const service = scope.resolve<ManualPaymentsService>("agestylesManualPayments");

  const result = await withOrderLock(scope, orderId, async () => {
    const { data: sellers } = await query.graph({
      entity: "order_seller",
      fields: ["seller_id"],
      filters: { order_id: orderId },
    });
    if (sellers.length !== 1 || (actor.sellerId && sellers[0].seller_id !== actor.sellerId))
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
    const payments = await service.listForOrder(orderId);
    const candidates = paymentId ? payments.filter(({ id }) => id === paymentId) : payments;
    if (paymentId && !candidates.length)
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cobro no encontrado.");
    const verified = candidates.find(({ status }) => status === "verified");
    // A second press, or a retry after losing the answer.
    if (!verified && candidates[0]?.voided_at) return { payment: candidates[0], changed: false };
    if (!verified)
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Este pedido no tiene un cobro registrado.",
      );
    const order = await (
      scope.resolve(Modules.ORDER) as unknown as {
        retrieveOrder(id: string, config: object): Promise<{ status: string }>;
      }
    ).retrieveOrder(orderId, { select: ["id", "status"] });
    if (order.status === "canceled")
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Este pedido está cancelado.");
    // What came back was already settled with the sales agent against this payment.
    const { data: returns } = await query.graph({
      entity: "return",
      fields: ["id", "status"],
      filters: { order_id: orderId },
    });
    if (returns.some(({ status }) => status === "received" || status === "partially_received"))
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Este pedido tiene devoluciones recibidas: su cobro ya no se puede anular.",
      );
    return service.voidPayment(verified.id, actor.id, reason);
  });

  if (result.changed)
    await emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.PAYMENT_VOIDED, {
      payment_id: result.payment.id,
      order_id: orderId,
      by_store: Boolean(actor.sellerId),
    });
  return result;
}
