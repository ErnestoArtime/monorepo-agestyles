import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import { queryGraph } from "./notifications";
import { listOrders } from "./order-list";
import { teams } from "./store-membership";

/**
 * What is left of a suspended store (AG-253). Mercur answers nothing to it, and its buyers would
 * be left without their orders: here its team sees and finishes the ones already placed. Nothing
 * else: no products, prices, stock or new sales.
 */
const RIGHTS: Record<string, readonly string[]> = {
  role_seller_administration: ["view", "edit", "manage"],
  role_seller_order_management: ["view", "edit"],
};

export async function suspendedStore(
  req: AuthenticatedMedusaRequest,
  right: "view" | "edit" | "manage",
) {
  const memberId = req.auth_context?.actor_id;
  const sellerId = req.get("x-seller-id");
  if (!memberId || req.auth_context.actor_type !== "member" || !sellerId)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en tu cuenta.");
  const [membership] = await teams(req.scope).listSellerMembers({
    seller_id: sellerId,
    member_id: memberId,
  });
  const rights = membership?.is_owner
    ? RIGHTS.role_seller_administration
    : (RIGHTS[membership?.role_id ?? ""] ?? []);
  if (!rights.includes(right))
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Tu rol no permite terminar los pedidos de esta tienda.",
    );
  const { data } = await queryGraph(req.scope).graph({
    entity: "seller",
    fields: ["name", "status", "status_reason"],
    filters: { id: sellerId },
  });
  if (data[0]?.status !== "suspended")
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Esta pantalla es solo para tiendas suspendidas. Abre tu tienda para ver sus pedidos.",
    );
  return {
    sellerId,
    memberId,
    can_cancel: rights.includes("manage"),
    store: { name: data[0].name, reason: data[0].status_reason ?? null },
  };
}

/** Its open orders, oldest page first, with what is needed to hand them over. */
export async function openOrders(scope: MedusaContainer, sellerId: string) {
  const orders: Record<string, any>[] = [];
  for (const stage of ["to_prepare", "to_deliver"])
    for (let offset = 0; ;) {
      const page = await listOrders(scope, sellerId, { stage, offset });
      orders.push(...page.orders);
      offset += page.orders.length;
      if (!page.orders.length || offset >= page.count) break;
    }
  if (!orders.length) return [];
  const { data } = await queryGraph(scope).graph({
    entity: "order",
    fields: ["id", "shipping_address.*"],
    filters: { id: orders.map(({ id }) => id as string) },
  });
  const places = new Map(data.map((row) => [row.id, row.shipping_address]));
  return orders.map((order) => {
    const place = places.get(order.id) as Record<string, string | null> | null | undefined;
    return {
      id: order.id,
      display_id: order.display_id,
      created_at: order.created_at,
      stage: order.stage,
      payment: order.payment,
      total: order.total,
      currency_code: order.currency_code,
      buyer: order.buyer_name || order.email,
      phone: place?.phone ?? null,
      address: [place?.address_1, place?.address_2, place?.city].filter(Boolean).join(", ") || null,
      items: (order.items ?? []).map((item: Record<string, any>) => ({
        id: item.id,
        title: item.title,
        variant: item.variant_title ?? null,
        quantity: Number(item.quantity),
      })),
    };
  });
}

/** Someone else's order and one that does not exist look the same. */
export async function requireOwnOrder(scope: MedusaContainer, sellerId: string, orderId: string) {
  if (!/^order_[A-Za-z0-9]+$/.test(orderId))
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
  const { data } = await queryGraph(scope).graph({
    entity: "order_seller",
    fields: ["seller_id"],
    filters: { order_id: orderId },
  });
  if (data.length !== 1 || data[0].seller_id !== sellerId)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
}
