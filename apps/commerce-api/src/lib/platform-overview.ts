/**
 * «Resumen del marketplace» (administración): pedidos, cobros, tiendas y compradores de toda la
 * plataforma en un período frente al anterior. Función pura para poder probarla sin base de datos.
 */
import { addDays } from "./admin-period-rules";

/** Orders of one store on one day. `total` is what the buyers have to pay. */
export type OrderedRow = {
  day: string;
  seller_id: string;
  currency_code: string;
  orders: number;
  total: number;
};
/** Orders whose payment was confirmed that day, by the total of the order. */
export type CollectedRow = { day: string; currency_code: string; total: number };
export type OverviewSeller = { id: string; name: string; status: string; day: string | null };

export function buildPlatformOverview(input: {
  period: { from: string; to: string; days: number };
  ordered: OrderedRow[];
  collected: CollectedRow[];
  buyers: { day: string; count: number }[];
  sellers: OverviewSeller[];
  productsByStatus: Record<string, number>;
  pendingPayments: number;
}) {
  const { from, to, days } = input.period;
  const before = addDays(from, -days);
  const now = ({ day }: { day: string }) => day >= from && day <= to;
  const previously = ({ day }: { day: string }) => day >= before && day < from;
  const byCurrency = (rows: CollectedRow[]) => {
    const totals: Record<string, number> = {};
    for (const row of rows) {
      const code = (row.currency_code || "usd").toUpperCase();
      totals[code] = Math.round(((totals[code] ?? 0) + row.total) * 100) / 100;
    }
    return totals;
  };
  const count = (rows: { orders?: number; count?: number }[]) =>
    rows.reduce((sum, row) => sum + (row.orders ?? row.count ?? 0), 0);

  const ordered = input.ordered.filter(now);
  const names = new Map(input.sellers.map((seller) => [seller.id, seller.name]));
  const perStore = new Map<string, { orders: number; revenue: number }>();
  for (const { seller_id: id, orders, total } of ordered) {
    const row = perStore.get(id) ?? { orders: 0, revenue: 0 };
    perStore.set(id, { orders: row.orders + orders, revenue: row.revenue + total });
  }
  const storesByStatus: Record<string, number> = {};
  for (const seller of input.sellers)
    storesByStatus[seller.status] = (storesByStatus[seller.status] ?? 0) + 1;
  const idle = input.sellers.filter(({ id, status }) => status === "open" && !perStore.has(id));
  const created = input.sellers.flatMap(({ day }) => (day ? [{ day, count: 1 }] : []));

  return {
    from,
    to,
    days,
    orders: { current: count(ordered), previous: count(input.ordered.filter(previously)) },
    /** What was ordered; `collected`, what somebody confirmed as paid. */
    revenue: {
      current: byCurrency(ordered),
      previous: byCurrency(input.ordered.filter(previously)),
    },
    collected: {
      current: byCurrency(input.collected.filter(now)),
      previous: byCurrency(input.collected.filter(previously)),
    },
    new_stores: {
      current: count(created.filter(now)),
      previous: count(created.filter(previously)),
    },
    new_buyers: {
      current: count(input.buyers.filter(now)),
      previous: count(input.buyers.filter(previously)),
    },
    /** Every day of the period, also those without orders. */
    series: Array.from({ length: days }, (_, index) => {
      const day = addDays(from, index);
      const rows = ordered.filter((row) => row.day === day);
      return {
        day,
        orders: count(rows),
        ordered: byCurrency(rows),
        collected: byCurrency(input.collected.filter((row) => row.day === day)),
      };
    }),
    stores: { total: input.sellers.length, by_status: storesByStatus },
    products: input.productsByStatus,
    pending_payments: input.pendingPayments,
    top_stores: [...perStore.entries()]
      .map(([id, row]) => ({ id, name: names.get(id) ?? "Tienda", ...row }))
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)
      .slice(0, 5),
    stores_without_sales: idle.length,
    without_sales: idle
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
      .slice(0, 100),
  };
}
