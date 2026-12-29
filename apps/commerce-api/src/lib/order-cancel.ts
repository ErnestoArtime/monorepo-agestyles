import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { cancelOrderFulfillmentWorkflow } from "@mercurjs/core/workflows/order/workflows/cancel-order-fulfillment";
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import { withOrderLock } from "./order-lock";
import { parseReason } from "./order-reason";

type Query = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

type Collection = {
  id: string;
  status: string;
  captured_amount?: number | string | null;
  refunded_amount?: number | string | null;
  payments?: {
    provider_id: string;
    captured_at?: string | Date | null;
    captures?: { id: string }[];
    refunds?: { id: string }[];
  }[];
};

export type StoreOrder = {
  id: string;
  status: string;
  customer_id?: string | null;
  metadata?: { pos_payment_method?: string } | null;
  items?: {
    id: string;
    offer?: {
      seller_id: string;
      inventory_item_link?: {
        inventory_item?: { id: string; location_levels?: { location_id: string }[] };
      }[];
    };
  }[];
  fulfillments?: {
    id: string;
    location_id: string;
    canceled_at?: string | Date | null;
    shipped_at?: string | Date | null;
    delivered_at?: string | Date | null;
    items?: { line_item_id: string; inventory_item_id: string }[];
  }[];
  payment_collections?: Collection[];
  cart?: {
    payment_collection?: Collection | null;
    metadata?: { pos_payment_method?: string } | null;
  } | null;
};

/** Fields of an order that `assertNotPaid` reads. */
const collectionFields = [
  "id",
  "status",
  "captured_amount",
  "refunded_amount",
  "payments.id",
  "payments.provider_id",
  "payments.captured_at",
  "payments.captures.id",
  "payments.refunds.id",
];

function isUnpaid(collection: Collection) {
  return (
    ["not_paid", "awaiting", "authorized"].includes(collection.status) &&
    Number(collection.captured_amount ?? 0) === 0 &&
    Number(collection.refunded_amount ?? 0) === 0 &&
    (collection.payments ?? []).every(
      (payment) =>
        payment.provider_id === "pp_system_default" &&
        !payment.captured_at &&
        !payment.captures?.length &&
        !payment.refunds?.length,
    )
  );
}

export const PAYMENT_STATE_FIELDS = [
  ...collectionFields.map((field) => "payment_collections." + field),
  ...collectionFields.map((field) => "cart.payment_collection." + field),
];

/** Refuses an order with a proof waiting, a payment recorded or any money captured or refunded. */
export async function assertNotPaid(scope: MedusaContainer, order: StoreOrder, message: string) {
  const proofs = await scope
    .resolve<ManualPaymentsService>("agestylesManualPayments")
    .listManualPayments(
      { order_id: order.id, status: ["pending", "verified"] },
      { select: ["id"], take: 1 },
    );
  const cart = order.cart?.payment_collection;
  if (
    proofs.length ||
    !(order.payment_collections ?? []).every(isUnpaid) ||
    (cart && !isUnpaid(cart))
  )
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
}

function notFound(): never {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
}

/**
 * Who cancels. `sellerId` and `customerId` limit it to their own orders; neither, the
 * administration. `reason` is optional and both the buyer and the store read it (AG-251).
 */
export type CancelActor = { id: string; sellerId?: string; customerId?: string; reason?: string };

/** Key of the order's metadata with who canceled it and why. */
export const CANCELLATION_KEY = "agestyles_cancellation";

/**
 * Mercur skips stock compensation silently if a line lost its offer link. Validate every parcel
 * before undoing the first one, so its units always go back to the store's stock.
 */
export async function assertParcelsReturnable(
  query: Query,
  sellerId: string,
  items: StoreOrder["items"],
  parcels: NonNullable<StoreOrder["fulfillments"]>,
) {
  const { data: locations } = await query.graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: sellerId },
  });
  for (const parcel of parcels) {
    if (
      !parcel.location_id ||
      !locations.some((l) => l.stock_location_id === parcel.location_id) ||
      !parcel.items?.length ||
      !parcel.items.every((item) => {
        const offer = items?.find((line) => line.id === item.line_item_id)?.offer;
        return (
          !!item.inventory_item_id &&
          offer?.seller_id === sellerId &&
          offer.inventory_item_link?.some(
            (link) =>
              link.inventory_item?.id === item.inventory_item_id &&
              link.inventory_item.location_levels?.some(
                (level) => level.location_id === parcel.location_id,
              ),
          )
        );
      })
    )
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Comprueba la oferta y el almacén antes de deshacer la preparación.",
      );
  }
}

/**
 * Cancels an order that has not been paid nor sent, giving its units back. False if it already was.
 * A buyer can only do it before the store starts preparing it (AG-248).
 */
export async function cancelOrder(
  scope: MedusaContainer,
  orderId: string,
  by: CancelActor,
): Promise<boolean> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const reason = parseReason(by.reason);
  return withOrderLock(scope, orderId, async () => {
    const { data: sellers } = await query.graph({
      entity: "order_seller",
      fields: ["seller_id"],
      filters: { order_id: orderId },
    });
    if (sellers.length !== 1) notFound();
    const sellerId = sellers[0].seller_id as string;
    if (by.sellerId && by.sellerId !== sellerId) notFound();

    // Mercur 2.4.1 keeps the uncaptured authorization on the cart. Only direct
    // order collections will be canceled or refunded by Medusa 2.22.3.
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "customer_id",
        "metadata",
        "cart.metadata",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "fulfillments.shipped_at",
        "fulfillments.delivered_at",
        "fulfillments.location_id",
        "fulfillments.items.line_item_id",
        "fulfillments.items.inventory_item_id",
        "items.id",
        "items.offer.seller_id",
        "items.offer.inventory_item_link.inventory_item.id",
        "items.offer.inventory_item_link.inventory_item.location_levels.location_id",
        ...PAYMENT_STATE_FIELDS,
      ],
      filters: { id: orderId, is_draft_order: false },
    });
    const order = data[0] as unknown as StoreOrder | undefined;
    if (!order) notFound();
    if (by.customerId && order.customer_id !== by.customerId) notFound();
    if (order.status === "canceled") return false;
    const active = (order.fulfillments ?? []).filter((f) => !f.canceled_at);
    if (by.customerId && active.length)
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "La tienda ya está preparando este pedido. Escríbele para pedir la cancelación.",
      );
    if (
      order.status !== "pending" ||
      order.metadata?.pos_payment_method ||
      order.cart?.metadata?.pos_payment_method ||
      active.some((f) => !f.id || f.shipped_at || f.delivered_at)
    ) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Solo se pueden cancelar pedidos pendientes sin despachar.",
      );
    }

    await assertNotPaid(
      scope,
      order,
      "Revisa los pagos y comprobantes antes de cancelar. Un cobro registrado se anula primero.",
    );
    const direct = order.payment_collections ?? [];
    const cart = order.cart?.payment_collection;

    // Reject ambiguous legacy links. Never cancel a collection attached to
    // another child order or shared through the original cart.
    if (direct.length) {
      const { data: links } = await query.graph({
        entity: "order_payment_collection",
        fields: ["order_id", "payment_collection_id"],
        filters: { payment_collection_id: direct.map(({ id }) => id) },
      });
      if (
        links.length !== direct.length ||
        links.some((link) => link.order_id !== orderId || link.payment_collection_id === cart?.id)
      ) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "No se puede cancelar un cobro compartido.",
        );
      }
    }

    if (active.length) {
      await assertParcelsReturnable(query as unknown as Query, sellerId, order.items, active);
      // Each completed reversal restores the reservation. A retry skips already
      // canceled parcels and the order workflow releases all remaining reservations.
      for (const parcel of active) {
        await cancelOrderFulfillmentWorkflow(scope).run({
          input: { order_id: orderId, fulfillment_id: parcel.id },
        });
      }
    }

    // Written before, so the notices sent by the cancellation can say it. The payment and the
    // state of the order were already checked under the lock.
    if (reason) {
      // Medusa merges the metadata: the other keys stay.
      await (
        scope.resolve(Modules.ORDER) as unknown as {
          updateOrders(id: string, data: { metadata: Record<string, unknown> }): Promise<unknown>;
        }
      ).updateOrders(orderId, {
        metadata: {
          [CANCELLATION_KEY]: {
            reason,
            by: by.customerId ? "customer" : by.sellerId ? "store" : "marketplace",
            at: new Date().toISOString(),
          },
        },
      });
    }

    // This workflow releases this order's reservations by line item, with
    // compensation, and emits order.canceled for Mercur and our subscribers.
    await cancelOrderWorkflow(scope).run({
      input: { order_id: orderId, canceled_by: by.id },
    });
    return true;
  });
}
