import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import { withOrderLock } from "../../../../../../lib/order-lock";

type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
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

type Order = {
  id: string;
  status: string;
  metadata?: { pos_payment_method?: string } | null;
  fulfillments?: { canceled_at?: string | Date | null }[];
  payment_collections?: Collection[];
  cart?: {
    payment_collection?: Collection | null;
    metadata?: { pos_payment_method?: string } | null;
  } | null;
};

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

function notFound(): never {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
}

export async function POST(req: SellerRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (req.permissions_enforced !== true || req.permissions?.orders !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cancelar pedidos.");
  }

  const orderId = req.params.id;
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const changed = await withOrderLock(req.scope, orderId, async () => {
    const { data: sellers } = await query.graph({
      entity: "order_seller",
      fields: ["seller_id"],
      filters: { order_id: orderId },
    });
    if (sellers.length !== 1 || sellers[0]?.seller_id !== sellerId) notFound();

    // Mercur 2.4.1 keeps the uncaptured authorization on the cart. Only direct
    // order collections will be canceled or refunded by Medusa 2.22.3.
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "metadata",
        "cart.metadata",
        "fulfillments.id",
        "fulfillments.canceled_at",
        ...collectionFields.map((field) => "payment_collections." + field),
        ...collectionFields.map((field) => "cart.payment_collection." + field),
      ],
      filters: { id: orderId, is_draft_order: false },
    });
    const order = data[0] as unknown as Order | undefined;
    if (!order) notFound();
    if (order.status === "canceled") return false;
    if (
      order.status !== "pending" ||
      order.metadata?.pos_payment_method ||
      order.cart?.metadata?.pos_payment_method ||
      order.fulfillments?.some((fulfillment) => !fulfillment.canceled_at)
    ) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Solo se pueden cancelar pedidos pendientes sin preparación activa.",
      );
    }

    const payments = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
    const proofs = await payments.listManualPayments(
      { order_id: orderId, status: ["pending", "verified"] },
      { select: ["id"], take: 1 },
    );
    const direct = order.payment_collections ?? [];
    const cart = order.cart?.payment_collection;
    if (proofs.length || !direct.every(isUnpaid) || (cart && !isUnpaid(cart))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Revisa los pagos y comprobantes antes de cancelar.",
      );
    }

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

    // This workflow releases this order's reservations by line item, with
    // compensation, and emits order.canceled for Mercur and our subscribers.
    await cancelOrderWorkflow(req.scope).run({
      input: { order_id: orderId, canceled_by: sellerId },
    });
    return true;
  });
  res.json({ order_id: orderId, status: "canceled", changed });
}
