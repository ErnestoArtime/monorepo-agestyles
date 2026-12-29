import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { requireAdministrator } from "../../../../../lib/codifiers";
import { exportOrders } from "../../../../../lib/order-list";
import { ordersToCsv, storeFilter } from "../../../../../lib/order-list-rules";

const MAX_EXPORT_ROWS = 5000;

/** CSV of the orders of the marketplace, with the same filters as the list (AG-254). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const store = storeFilter(req.query.tienda);
  const orders = await exportOrders(req.scope, store, req.query, MAX_EXPORT_ROWS + 1);
  if (orders.length > MAX_EXPORT_ROWS)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Hay más de 5.000 pedidos. Elige antes unas fechas para exportar menos.",
    );
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", 'attachment; filename="pedidos-agestyles.csv"');
  res.setHeader("cache-control", "no-store");
  res.send(ordersToCsv(orders, true));
}
