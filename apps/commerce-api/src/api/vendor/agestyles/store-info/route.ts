import type { MedusaResponse } from "@medusajs/framework/http";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";
import { readSellerInfo, writeEditedInfo } from "../../../../lib/store-info";

/** The store's own information, for its team. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({ info: await readSellerInfo(req.scope, actor.sellerId), can_edit: actor.isManager });
}

/** Only the owner or the store's administration may change it. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.json({ info: await writeEditedInfo(req.scope, actor.sellerId, req.body), can_edit: true });
}
