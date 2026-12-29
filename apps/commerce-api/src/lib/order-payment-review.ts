import type { ManualPaymentsService } from "@agestyles/manual-payments";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "./notifications";
import { withOrderLock } from "./order-lock";
import { parseReason } from "./order-reason";

type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: { seller_id?: string }[] }>;
};

/** A proof of one of the store's orders. Someone else's and one that does not exist look the same. */
export async function storePayment(scope: MedusaContainer, sellerId: string, paymentId: string) {
  const service = scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  const payment = await service.retrievePayment(paymentId).catch(() => null);
  const { data } = payment
    ? await (scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph).graph({
        entity: "order_seller",
        fields: ["seller_id"],
        filters: { order_id: payment.order_id },
      })
    : { data: [] };
  if (!payment || data.length !== 1 || data[0].seller_id !== sellerId)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Comprobante no encontrado.");
  return { service, payment };
}

/** The store did not find the money: the buyer reads why and can send another proof (AG-251). */
export async function rejectStorePayment(
  scope: MedusaContainer,
  input: { sellerId: string; memberId: string; paymentId: string; reason: unknown },
) {
  const reason = parseReason(input.reason);
  if (!reason)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Escribe por qué lo rechazas: el comprador lo leerá.",
    );
  const { service, payment } = await storePayment(scope, input.sellerId, input.paymentId);
  const result = await withOrderLock(scope, payment.order_id, () =>
    service.reviewPayment(payment.id, input.memberId, { status: "rejected", reason }),
  );
  if (result.changed)
    await emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.PAYMENT_REJECTED, {
      payment_id: payment.id,
      order_id: payment.order_id,
      by_store: true,
    });
  return result;
}
