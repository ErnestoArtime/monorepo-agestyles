import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

type Scope = Pick<MedusaContainer, "resolve">;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};
type LineFilter = { product_id?: string; variant_id?: string[] };
type OrderModule = {
  listOrderLineItems(
    filters: LineFilter,
    config: { select: string[]; take?: number | null },
  ): Promise<{ id: string; variant_id: string | null }[]>;
};
export type ProductOrder = {
  order_id: string;
  display_id: number | null;
  variant_id: string | null;
  quantity: number;
  created_at: string;
  canceled_at: string | null;
  /** Prepared and not delivered yet: its reservation is gone, but it may still come back. */
  on_its_way: boolean;
};

const iso = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

export async function wasOrdered(scope: Scope, productId: string) {
  const lines = await (scope.resolve(Modules.ORDER) as unknown as OrderModule).listOrderLineItems(
    { product_id: productId },
    { select: ["id"], take: 1 },
  );
  return lines.length > 0;
}

/** Orders with some variants of a product, optionally only those of one store. */
export async function productOrders(
  scope: Scope,
  variantIds: string[],
  sellerId?: string,
): Promise<ProductOrder[]> {
  if (!variantIds.length) return [];
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const lines = await (scope.resolve(Modules.ORDER) as unknown as OrderModule).listOrderLineItems(
    { variant_id: variantIds },
    { select: ["id", "variant_id"], take: null },
  );
  if (!lines.length) return [];
  const { data: items } = await query.graph({
    entity: "order_item",
    fields: ["order_id", "item_id"],
    filters: { item_id: lines.map(({ id }) => id) },
  });
  const orderIds = [...new Set(items.map((row) => String(row.order_id)))];
  if (!orderIds.length) return [];
  const [{ data: orders }, own] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "created_at",
        "canceled_at",
        "items.id",
        "items.variant_id",
        "items.quantity",
        "fulfillments.canceled_at",
        "fulfillments.delivered_at",
        "fulfillments.items.line_item_id",
      ],
      filters: { id: orderIds },
    }),
    sellerId
      ? query
          .graph({
            entity: "order_seller",
            fields: ["order_id"],
            filters: { seller_id: sellerId, order_id: orderIds },
          })
          .then(({ data }) => new Set(data.map((row) => row.order_id)))
      : null,
  ]);
  const wanted = new Set(variantIds);
  return orders
    .filter((order) => !own || own.has(order.id))
    .flatMap((order) =>
      ((order.items ?? []) as Record<string, any>[])
        .filter((item) => wanted.has(item.variant_id))
        .map((item) => ({
          order_id: String(order.id),
          display_id: order.display_id ?? null,
          variant_id: item.variant_id ?? null,
          quantity: Number(item.quantity),
          created_at: iso(order.created_at)!,
          canceled_at: order.status === "canceled" ? iso(order.canceled_at) : null,
          on_its_way:
            order.status !== "canceled" &&
            ((order.fulfillments ?? []) as Record<string, any>[]).some(
              (parcel) =>
                parcel &&
                !parcel.canceled_at &&
                !parcel.delivered_at &&
                (parcel.items ?? []).some((row: any) => row?.line_item_id === item.id),
            ),
        })),
    );
}
