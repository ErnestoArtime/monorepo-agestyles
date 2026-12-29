import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireAdministrator } from "../../../../lib/codifiers";
import { listOrders } from "../../../../lib/order-list";
import { storeFilter } from "../../../../lib/order-list-rules";

/** Every order of the marketplace, with the filters of a store's list and `tienda` (AG-254). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const store = storeFilter(req.query.tienda);
  res.json(await listOrders(req.scope, store, req.query));
}
