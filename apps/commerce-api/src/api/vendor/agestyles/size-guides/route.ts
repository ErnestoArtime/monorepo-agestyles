import type { MedusaResponse } from "@medusajs/framework/http";
import { sizeGuidesResponse, writeSizeGuides } from "../../../../lib/size-guides";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** The store's size guides (AG-256), for its team. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({
    ...(await sizeGuidesResponse(req.scope, actor.sellerId)),
    can_edit: actor.isManager,
  });
}

/** Only who runs the store. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.json({ guides: await writeSizeGuides(req.scope, actor.sellerId, req.body) });
}
