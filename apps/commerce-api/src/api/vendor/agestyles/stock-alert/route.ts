import type { MedusaResponse } from "@medusajs/framework/http";
import { readStockAlerts, writeStockAlert } from "../../../../lib/stock-alert";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** With how many units left this store wants to be told (AG-238). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const { sellerId, isManager } = await resolveCommissionActor(req);
  const threshold = (await readStockAlerts(req.scope, [sellerId])).get(sellerId);
  res.json({ threshold, can_edit: isManager });
}

/** It is one setting for the whole team: only the owner or the store's administration. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const { threshold } = (req.body ?? {}) as { threshold?: unknown };
  res.json({
    threshold: await writeStockAlert(req.scope, actor.sellerId, threshold),
    can_edit: true,
  });
}
