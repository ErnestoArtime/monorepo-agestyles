import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listAdminLog } from "../../../../lib/admin-log";
import { requireAdministrator } from "../../../../lib/codifiers";

/** Who changed what in the administration (AG-254). Filters: `area`, `actor`, `target`, dates. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.json(await listAdminLog(req.scope, req.query));
}
