import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import { buyerMayCancel } from "./guest-orders-rules";
import { queryGraph } from "./notifications";

type Line = {
  id: string;
  product_id?: string | null;
  variant_id?: string | null;
  quantity: number;
  offer?: { id: string } | null;
};

/** What the buyer can do with one of their own orders: cancel it, open its products, buy again. */
export async function buyerOrder(
  scope: Pick<MedusaContainer, "resolve">,
  customerId: string,
  id: string,
) {
  const { data } = await queryGraph(scope).graph({
    entity: "order",
    fields: [
      "id",
      "status",
      "fulfillments.id",
      "fulfillments.canceled_at",
      "items.id",
      "items.product_id",
      "items.variant_id",
      "items.quantity",
      "items.offer.id",
    ],
    filters: { id, customer_id: customerId, is_draft_order: false },
  });
  const order = data[0] as
    { status: string; fulfillments?: { canceled_at?: unknown }[]; items?: Line[] } | undefined;
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
  const proofs = await scope
    .resolve<ManualPaymentsService>("agestylesManualPayments")
    .listManualPayments(
      { order_id: id, status: ["pending", "verified"] },
      { select: ["id"], take: 1 },
    );
  return {
    can_cancel: buyerMayCancel(order, proofs.length),
    lines: (order.items ?? []).map((item) => ({
      id: item.id,
      product_id: item.product_id ?? null,
      variant_id: item.variant_id ?? null,
      offer_id: item.offer?.id ?? null,
      quantity: Number(item.quantity),
    })),
  };
}
