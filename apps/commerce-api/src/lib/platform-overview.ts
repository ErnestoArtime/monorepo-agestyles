/**
 * «Resumen del marketplace» (administración): ventas, pedidos y tiendas de toda la plataforma
 * en un período. Función pura para poder probarla sin base de datos.
 */
import { lineAmount } from "./analytics";

export type OverviewOrder = {
  seller_id: string;
  status: string;
  currency_code: string;
  created_at: string | Date;
  items: Parameters<typeof lineAmount>[0][];
};
export type OverviewSeller = { id: string; name: string; status: string };

const DAY = 86_400_000;

export function buildPlatformOverview(input: {
  orders: OverviewOrder[];
  sellers: OverviewSeller[];
  productsByStatus: Record<string, number>;
  pendingPayments: number;
  now: Date;
  days: number;
}) {
  const { now, days } = input;
  const from = now.getTime() - days * DAY;
  const previousFrom = from - days * DAY;
  const live = input.orders.filter((order) => order.status !== "canceled");
  const inPeriod = live.filter((order) => new Date(order.created_at).getTime() >= from);
  const previous = live.filter((order) => {
    const at = new Date(order.created_at).getTime();
    return at >= previousFrom && at < from;
  });
  const total = (order: OverviewOrder) =>
    order.items.reduce((sum, item) => sum + lineAmount(item), 0);
  const byCurrency = (orders: OverviewOrder[]) => {
    const totals: Record<string, number> = {};
    for (const order of orders) {
      const code = (order.currency_code || "usd").toUpperCase();
      totals[code] = (totals[code] ?? 0) + total(order);
    }
    return totals;
  };
  const names = new Map(input.sellers.map((seller) => [seller.id, seller.name]));
  const perStore = new Map<string, { orders: number; revenue: number }>();
  for (const order of inPeriod) {
    const row = perStore.get(order.seller_id) ?? { orders: 0, revenue: 0 };
    row.orders += 1;
    row.revenue += total(order);
    perStore.set(order.seller_id, row);
  }
  const storesByStatus: Record<string, number> = {};
  for (const seller of input.sellers) {
    storesByStatus[seller.status] = (storesByStatus[seller.status] ?? 0) + 1;
  }
  return {
    days,
    orders: { current: inPeriod.length, previous: previous.length },
    revenue: { current: byCurrency(inPeriod), previous: byCurrency(previous) },
    stores: { total: input.sellers.length, by_status: storesByStatus },
    products: input.productsByStatus,
    pending_payments: input.pendingPayments,
    top_stores: [...perStore.entries()]
      .map(([id, row]) => ({ id, name: names.get(id) ?? "Tienda", ...row }))
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)
      .slice(0, 5),
    stores_without_sales: input.sellers.filter(
      (seller) => seller.status === "approved" && !perStore.has(seller.id),
    ).length,
  };
}
