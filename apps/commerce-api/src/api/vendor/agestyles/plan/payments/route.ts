import type { MedusaResponse } from "@medusajs/framework/http";
import { readStorePlan, reportPayment } from "../../../../../lib/plan-billing";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../lib/vendor-commissions";

/** «Ya pagué» (AG-82): `{ plan_id, period, currency, reference, note? }`, for managers. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  await reportPayment(req.scope, actor.sellerId, req.body);
  res.json({ ...(await readStorePlan(req.scope, actor.sellerId)), can_edit: true });
}
