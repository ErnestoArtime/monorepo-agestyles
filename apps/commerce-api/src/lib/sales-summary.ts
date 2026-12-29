import type { MedusaContainer } from "@medusajs/framework/types";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";
import { weekStart } from "./analytics-period";
import { orderMoney } from "./order-list";

type Sold = { created_at: Date; total: number; payment: string };

/** What was sold since a moment and how much of it is already collected. */
export function sumSales(sales: Sold[], since: Date) {
  const counted = sales.filter(
    ({ created_at, payment }) => payment !== "none" && created_at >= since,
  );
  const amount = (rows: Sold[]) =>
    Math.round(rows.reduce((sum, { total }) => sum + total, 0) * 100) / 100;
  return {
    amount: amount(counted),
    count: counted.length,
    collected: amount(counted.filter(({ payment }) => payment === "paid")),
  };
}

/** «Hoy» and «Esta semana» of the store (AG-252): days of La Habana, weeks from Monday. */
export async function salesSummary(scope: MedusaContainer, seller: string, now = new Date()) {
  const { havanaDay, havanaMoment } = await import("@agestyles/domain/havana");
  const today = havanaDay(now);
  const monday = weekStart(today);
  const from = havanaMoment(monday)!;
  const [orders, manual] = await Promise.all([
    orderMoney(scope, seller, monday),
    scope
      .resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE)
      .listAgentSales(
        { seller_id: seller, source: "manual", status: "paid", created_at: { $gte: from } },
        { select: ["id", "created_at", "total"], take: 20_000 },
      ),
  ]);
  const sales: Sold[] = [
    ...orders,
    ...manual.map(({ created_at, total }) => ({
      created_at: new Date(created_at),
      total: Number(total),
      payment: "paid",
    })),
  ];
  return { today: sumSales(sales, havanaMoment(today)!), week: sumSales(sales, from) };
}
