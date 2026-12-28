import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import {
  listCustomers,
  requireOrders,
  type CustomersRequest,
} from "../../../../../lib/store-customers";
import { customersToCsv } from "../../../../../lib/store-customers-rules";
import {
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../lib/vendor-commissions";

const MAX_EXPORT_ROWS = 5000;

/** CSV of the whole list, or of a search; only for the owner and the store's administration. */
export async function GET(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "view");
  const actor = await resolveCommissionActor(req as CommissionRequest);
  if (!actor.isManager)
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el titular y la administración de la tienda pueden exportar los clientes.",
    );
  const { q, sort } = req.query;
  const { customers, count } = await listCustomers(
    req.scope,
    sellerId,
    { q, sort },
    MAX_EXPORT_ROWS,
  );
  if (count > MAX_EXPORT_ROWS)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Hay más de 5.000 clientes. Busca antes un nombre o un teléfono para exportar menos.",
    );
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="clientes-${date}.csv"`);
  res.setHeader("cache-control", "no-store");
  res.send(customersToCsv(customers));
}
