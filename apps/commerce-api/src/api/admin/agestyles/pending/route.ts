import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { pendingQueues } from "../../../../lib/admin-pending";
import { requireAdministrator } from "../../../../lib/codifiers";

/** What waits for a decision of the administration, for its summary and its menu (AG-254). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.json({ pending: await pendingQueues(req.scope) });
}
