import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listAdminProducts } from "../../../../lib/admin-products";
import { requireAdministrator } from "../../../../lib/codifiers";

/** Products of every store (AG-254). Filters: `q`, `tienda`, `categoria`, `estado`, `offset`. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.json(await listAdminProducts(req.scope, req.query));
}
