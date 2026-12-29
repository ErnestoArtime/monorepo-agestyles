import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { orderActor, requireOrderManager } from "../../../../../lib/order-actor";
import { exportOrders } from "../../../../../lib/order-list";
import { ordersToCsv } from "../../../../../lib/order-list-rules";

const MAX_EXPORT_ROWS = 5000;

/** CSV with the same filters as the list. It has names and phones: only for who runs the store. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, memberId } = orderActor(req, "view");
  await requireOrderManager(req.scope, sellerId, memberId, "exportar los pedidos");
  const orders = await exportOrders(req.scope, sellerId, req.query, MAX_EXPORT_ROWS + 1);
  if (orders.length > MAX_EXPORT_ROWS)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Hay más de 5.000 pedidos. Elige antes unas fechas para exportar menos.",
    );
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="pedidos-${date}.csv"`);
  res.setHeader("cache-control", "no-store");
  res.send(ordersToCsv(orders));
}
