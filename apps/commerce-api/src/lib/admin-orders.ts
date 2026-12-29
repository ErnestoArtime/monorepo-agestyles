import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { requireAdministrator } from "./codifiers";
import { readSellerInfo } from "./store-info";

type Row = Record<string, any>;
type Sql = { raw(sql: string, bindings: Record<string, unknown>): Promise<{ rows: Row[] }> };

/** The administrator who acts and the store of the order, which may be any (AG-254). */
export async function orderAsAdministrator(req: AuthenticatedMedusaRequest<unknown>) {
  requireAdministrator(req);
  const orderId = req.params.id;
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order_seller",
    fields: ["seller_id"],
    filters: { order_id: orderId },
  });
  if (data.length !== 1)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
  return { actorId: req.auth_context.actor_id, orderId, sellerId: data[0].seller_id as string };
}

/** How to reach the store of an order: its public phones and, when it has none, its owner. */
export async function storeContact(scope: MedusaContainer, sellerId: string) {
  const [info, { rows }] = await Promise.all([
    readSellerInfo(scope, sellerId),
    (scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql).raw(
      `select s.id, s.name, s.status, s.email,
        (select m.email from seller_member sm join member m on m.id = sm.member_id
          where sm.seller_id = s.id and sm.is_owner and sm.deleted_at is null limit 1) as owner
      from seller s where s.id = :seller`,
      { seller: sellerId },
    ),
  ]);
  return {
    id: sellerId,
    name: (rows[0]?.name as string) ?? "Tienda",
    status: (rows[0]?.status as string) ?? null,
    whatsapp: info.whatsapp,
    phones: info.phones,
    email: info.email ?? rows[0]?.owner ?? rows[0]?.email ?? null,
  };
}

/** Puts the order, the store and the buyer beside each payment, so nobody confirms it blind. */
export async function withOrderNames<T extends { order_id: string }>(
  scope: MedusaContainer,
  payments: T[],
) {
  const ids = [...new Set(payments.map(({ order_id: id }) => id))];
  if (!ids.length) return payments;
  const { rows } = await (
    scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql
  ).raw(
    `select o.id, o.display_id, link.seller_id, s.name as store,
      coalesce(nullif(trim(concat_ws(' ', a.first_name, a.last_name)), ''), o.email) as buyer
    from "order" o
    left join order_order_seller_seller link on link.order_id = o.id and link.deleted_at is null
    left join seller s on s.id = link.seller_id
    left join order_address a on a.id = o.shipping_address_id
    where o.id = any(:ids)`,
    { ids },
  );
  const orders = new Map(rows.map((row) => [row.id as string, row]));
  return payments.map((payment) => {
    const order = orders.get(payment.order_id);
    return {
      ...payment,
      order_number: order?.display_id ?? null,
      store: order?.store ?? null,
      buyer: order?.buyer ?? null,
    };
  });
}
