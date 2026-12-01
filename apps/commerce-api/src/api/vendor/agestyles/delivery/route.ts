import type { MedusaResponse } from "@medusajs/framework/http";
import { readStoreDelivery, writeStoreDelivery } from "../../../../lib/delivery";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** The marketplace delivery prices and this store's own ones (AG-77). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({
    ...(await readStoreDelivery(req.scope, actor.sellerId)),
    can_edit: actor.isManager,
  });
}

/** Only the owner or the store's administration, and only if the marketplace allows it. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.json({
    ...(await writeStoreDelivery(req.scope, actor.sellerId, req.body)),
    can_edit: true,
  });
}
