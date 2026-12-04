import type { MedusaResponse } from "@medusajs/framework/http";
import { readStorePlan } from "../../../../lib/plan-billing";
import { resolveCommissionActor, type CommissionRequest } from "../../../../lib/vendor-commissions";

/**
 * The selected store's plan (AG-82): what it includes, what can be paid and how, its payments and
 * hidden products. Any member may read it; paying and choosing products is for managers.
 */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({ ...(await readStorePlan(req.scope, actor.sellerId)), can_edit: actor.isManager });
}
