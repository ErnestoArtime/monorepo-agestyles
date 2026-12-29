import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { cancelOrderFulfillmentWorkflow } from "@mercurjs/core/workflows/order/workflows/cancel-order-fulfillment";
import { updateFulfillmentWorkflow } from "@medusajs/medusa/core-flows";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "./notifications";
import { assertParcelsReturnable, type StoreOrder } from "./order-cancel";
import { withOrderLock } from "./order-lock";

type Stage = "pending" | "preparing" | "ready" | "dispatched" | "delivered";
type Parcel = NonNullable<StoreOrder["fulfillments"]>[number] & {
  packed_at?: string | Date | null;
  items?: { line_item_id: string; inventory_item_id: string; quantity: number }[];
};
type Order = Omit<StoreOrder, "fulfillments"> & { version: number; fulfillments?: Parcel[] };
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

const PREVIOUS: Record<Exclude<Stage, "pending">, Stage> = {
  preparing: "pending",
  ready: "preparing",
  dispatched: "ready",
  delivered: "dispatched",
};

const stageOf = (parcel: Parcel): Exclude<Stage, "pending"> =>
  parcel.delivered_at
    ? "delivered"
    : parcel.shipped_at
      ? "dispatched"
      : parcel.packed_at
        ? "ready"
        : "preparing";

/**
 * AG-251: takes a parcel back one stage when it was moved by mistake. From «en preparación» its
 * units go back to the stock, reserved for the same order. `from` is the stage the person was
 * looking at, so a second press does not take it back twice. Once delivered only the
 * administration of the marketplace may do it (`marketplace`).
 */
export async function stepBackOrder(
  scope: MedusaContainer,
  input: {
    orderId: string;
    fulfillmentId: string;
    from: unknown;
    actor: { id: string; sellerId?: string; marketplace?: boolean };
  },
): Promise<{ stage: Stage; changed: boolean }> {
  const { orderId, fulfillmentId, actor } = input;
  const from = input.from as Exclude<Stage, "pending">;
  if (typeof from !== "string" || !Object.prototype.hasOwnProperty.call(PREVIOUS, from))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Indica la etapa que quieres deshacer.");
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

  const result = await withOrderLock(scope, orderId, async () => {
    const { data: sellers } = await query.graph({
      entity: "order_seller",
      fields: ["seller_id"],
      filters: { order_id: orderId },
    });
    const sellerId = sellers[0]?.seller_id as string;
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "version",
        "fulfillments.id",
        "fulfillments.location_id",
        "fulfillments.packed_at",
        "fulfillments.shipped_at",
        "fulfillments.delivered_at",
        "fulfillments.canceled_at",
        "fulfillments.items.line_item_id",
        "fulfillments.items.inventory_item_id",
        "fulfillments.items.quantity",
        "items.id",
        "items.offer.seller_id",
        "items.offer.inventory_item_link.inventory_item.id",
        "items.offer.inventory_item_link.inventory_item.location_levels.location_id",
      ],
      filters: { id: orderId, is_draft_order: false },
    });
    const order = data[0] as unknown as Order | undefined;
    const parcel = order?.fulfillments?.find(({ id }) => id === fulfillmentId);
    if (
      sellers.length !== 1 ||
      (actor.sellerId && actor.sellerId !== sellerId) ||
      !order ||
      !parcel
    )
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
    if (order.status === "canceled")
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Este pedido está cancelado.");
    const to = PREVIOUS[from];
    const now: Stage = parcel.canceled_at ? "pending" : stageOf(parcel);
    if (now === to) return { stage: to, changed: false };
    if (now !== from)
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "El pedido ya está en otra etapa. Actualízalo.",
      );

    if (from === "delivered") {
      if (!actor.marketplace)
        throw new MedusaError(
          MedusaError.Types.FORBIDDEN,
          "Un pedido entregado solo lo puede corregir la administración de AgeStyles.",
        );
      const { data: returns } = await query.graph({
        entity: "return",
        fields: ["id", "status"],
        filters: { order_id: orderId },
      });
      if (returns.some(({ status }) => status !== "canceled"))
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Este pedido tiene una devolución: ya no se puede deshacer la entrega.",
        );
    }

    if (from === "preparing") {
      await assertParcelsReturnable(query, sellerId, order.items, [parcel]);
      await cancelOrderFulfillmentWorkflow(scope).run({
        input: { order_id: orderId, fulfillment_id: parcel.id },
      });
    } else {
      if (from !== "ready")
        await setMovedQuantity(
          scope,
          order,
          parcel,
          from === "dispatched" ? "shipped" : "delivered",
        );
      await updateFulfillmentWorkflow(scope).run({
        input: {
          id: parcel.id,
          ...(from === "ready"
            ? { packed_at: null }
            : from === "dispatched"
              ? { shipped_at: null }
              : { delivered_at: null }),
        } as never,
      });
    }
    return { stage: to, changed: true };
  });

  if (result.changed)
    await emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.ORDER_STAGE, {
      order_id: orderId,
      fulfillment_id: fulfillmentId,
      action: "back",
      to: result.stage,
      at: Date.now(),
    });
  return result;
}

/**
 * Medusa has no way back from a shipment or a delivery, but it counts the units of each line and
 * would refuse to send them again. The count is what the other parcels carry, not a subtraction,
 * so repeating it after a failure gives the same.
 */
async function setMovedQuantity(
  scope: MedusaContainer,
  order: Order,
  parcel: Parcel,
  step: "shipped" | "delivered",
) {
  const service = scope.resolve(Modules.ORDER) as unknown as {
    updateOrderItem(selector: object, data: object): Promise<unknown>;
  };
  const others = (order.fulfillments ?? []).filter(
    (other) => other.id !== parcel.id && !other.canceled_at && other[`${step}_at`],
  );
  for (const lineId of new Set((parcel.items ?? []).map((item) => item.line_item_id))) {
    const quantity = others
      .flatMap(({ items }) => items ?? [])
      .filter((item) => item.line_item_id === lineId)
      .reduce((sum, item) => sum + Number(item.quantity), 0);
    await service.updateOrderItem(
      { order_id: order.id, version: order.version, item_id: lineId },
      { [`${step}_quantity`]: quantity },
    );
  }
}
