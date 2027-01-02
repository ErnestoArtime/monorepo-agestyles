import type { MedusaResponse } from "@medusajs/framework/http";
import { readHomeDelivery, writeHomeDelivery } from "../../../../lib/home-delivery";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** Whether the store takes orders home and its fixed price (AG-212). In every plan. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const delivery = await readHomeDelivery(req.scope, actor.sellerId);
  res.setHeader("cache-control", "private, no-store");
  res.json({
    ...delivery,
    ...(!actor.isManager && !delivery.location_public
      ? { location: null, line: null, reference: null }
      : {}),
    can_edit: actor.isManager,
  });
}

export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.json({ ...(await writeHomeDelivery(req.scope, actor.sellerId, req.body)), can_edit: true });
}
