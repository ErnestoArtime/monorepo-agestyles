import type { MedusaResponse } from "@medusajs/framework/http";
import { readSalesMode, writeSalesMode } from "../../../../lib/sales-mode";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** How this store takes orders: the platform checkout or «solo catálogo + WhatsApp» (AG-80). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({ ...(await readSalesMode(req.scope, actor.sellerId)), can_edit: actor.isManager });
}

export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.json({ ...(await writeSalesMode(req.scope, actor.sellerId, req.body)), can_edit: true });
}
