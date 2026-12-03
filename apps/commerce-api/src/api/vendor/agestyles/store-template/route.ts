import type { MedusaResponse } from "@medusajs/framework/http";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";
import {
  parseTemplateBody,
  readSellerTemplate,
  writeSellerTemplate,
} from "../../../../lib/store-template";

/** The look of the store's public page, for its team (AG-80). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({
    template: await readSellerTemplate(req.scope, actor.sellerId),
    can_edit: actor.isManager,
  });
}

/** Only the owner or the store's administration may change it. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const template = await parseTemplateBody(req.body);
  res.json({
    template: await writeSellerTemplate(req.scope, actor.sellerId, template),
    can_edit: true,
  });
}
