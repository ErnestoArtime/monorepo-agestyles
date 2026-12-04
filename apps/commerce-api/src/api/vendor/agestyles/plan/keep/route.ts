import type { MedusaResponse } from "@medusajs/framework/http";
import { readStorePlan, setKeptProducts } from "../../../../../lib/plan-billing";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../lib/vendor-commissions";

/** Products to keep visible if the plan has to hide some (AG-82): `{ product_ids }`. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  await setKeptProducts(req.scope, actor.sellerId, req.body);
  res.json({ ...(await readStorePlan(req.scope, actor.sellerId)), can_edit: true });
}
