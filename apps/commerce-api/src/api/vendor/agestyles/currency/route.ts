import type { MedusaResponse } from "@medusajs/framework/http";
import { readStoreCurrency, writeStoreCurrency } from "../../../../lib/store-currency";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** This store's rate and rounding for CUP prices (AG-78). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({ ...(await readStoreCurrency(req.scope, actor.sellerId)), can_edit: actor.isManager });
}

/** Only the owner or the store's administration, and only inside the safety band. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.json({ ...(await writeStoreCurrency(req.scope, actor.sellerId, req.body)), can_edit: true });
}
