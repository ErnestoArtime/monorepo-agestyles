import type { ManualPaymentsService } from "@agestyles/manual-payments";
import { assertPaymentMatchesOrder } from "@agestyles/manual-payments";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "./notifications";
import { withOrderLock } from "./order-lock";
import { assertCupProof, currentSettlement } from "./order-settlement";

/**
 * AG-208: a store records that it was paid for an online order. Decided by Ernesto on 28 dic 2026:
 * the store does it on its own and who did it stays written (`reviewed_by` holds the team member).
 * It is a manual payment like the buyer's proof, already verified, so the order, the commission of
 * the sales agent and the notices follow the same path as when the administration verifies one.
 */
export const COLLECTION_METHODS = ["cash", "transfer", "other"] as const;
export type CollectionMethod = (typeof COLLECTION_METHODS)[number];

type OrderRow = {
  id: string;
  customer_id: string | null;
  currency_code: string;
  total: number;
  status: string;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

const notAllowed = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
};

export async function collectOrder(
  scope: MedusaContainer,
  input: {
    orderId: string;
    sellerId: string;
    memberId: string;
    method: CollectionMethod;
    note?: string;
  },
) {
  const { orderId, sellerId, memberId, method, note } = input;
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const service = scope.resolve<ManualPaymentsService>("agestylesManualPayments");

  const result = await withOrderLock(scope, orderId, async () => {
    const { data: sellers } = await query.graph({
      entity: "order_seller",
      fields: ["seller_id"],
      filters: { order_id: orderId },
    });
    // Someone else's order and one that does not exist look the same.
    if (sellers.length !== 1 || sellers[0].seller_id !== sellerId)
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
    const order = (await (
      scope.resolve(Modules.ORDER) as unknown as {
        retrieveOrder(id: string, config: { select: string[] }): Promise<OrderRow>;
      }
    ).retrieveOrder(orderId, {
      select: ["id", "customer_id", "currency_code", "total", "status"],
    })) as OrderRow;
    if (order.status === "canceled") notAllowed("Este pedido está cancelado.");
    if (!(Number(order.total) > 0)) notAllowed("Este pedido no tiene nada por cobrar.");

    const proofs = await service.listForOrder(orderId);
    const verified = proofs.find(({ status }) => status === "verified");
    // Pressing twice, or a retry after losing the answer.
    if (verified) return { payment: verified, changed: false };

    // The buyer already declared it: the store confirms that same payment if it is the whole one.
    let pending = proofs.find(({ status }) => status === "pending");
    if (pending) {
      try {
        if (pending.currency_code === "cup")
          await assertCupProof(scope, orderId, Number(pending.amount));
        else assertPaymentMatchesOrder(pending, order);
      } catch {
        notAllowed(
          "El comprador envió un comprobante por otro importe. Recházalo explicando qué falta y registra el cobro cuando lo tengas completo.",
        );
      }
    } else {
      const settlement = await currentSettlement(scope, orderId);
      const { data: groups } = await query.graph({
        entity: "order_group_order",
        fields: ["order_group_id"],
        filters: { order_id: orderId },
      });
      pending = await service.submitPayment({
        order_id: orderId,
        order_group_id: (groups[0]?.order_group_id as string | undefined) ?? null,
        // An order without an account still needs someone in the record.
        customer_id: order.customer_id ?? "guest",
        seller_id: sellerId,
        amount: settlement ? settlement.amount : Math.round(Number(order.total) * 100) / 100,
        currency_code: settlement ? "cup" : order.currency_code,
        method,
        // The administration can record it too (AG-254), and then it was not the store.
        reference: memberId.startsWith("user_")
          ? "Cobro registrado por AgeStyles"
          : "Cobro registrado por la tienda",
        receipt_url: null,
        notes: note?.trim() || null,
      });
    }
    // If this fails the payment stays pending and pressing again confirms it.
    return service.reviewPayment(pending.id, memberId, { status: "verified" });
  });

  if (result.changed)
    await emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.PAYMENT_VERIFIED, {
      payment_id: result.payment.id,
      order_id: orderId,
      by_store: true,
    });
  return result;
}
