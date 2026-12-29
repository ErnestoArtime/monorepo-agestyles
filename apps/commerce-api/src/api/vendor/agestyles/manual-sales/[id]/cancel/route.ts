import type { MedusaResponse } from "@medusajs/framework/http";
import { parseReversalNote } from "@agestyles/sales-commissions";
import {
  cancelManualSale,
  manualSaleDetail,
  memberEmail,
} from "../../../../../../lib/manual-sales";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../../lib/vendor-commissions";

/**
 * Annuls a manual sale and, unless `restock` is false, puts its units back where they left
 * (AG-252). Repeating it changes nothing.
 */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const { reversed } = await cancelManualSale(req.scope, actor.sellerId, req.params.id, {
    actor: { id: actor.memberId, email: await memberEmail(req, actor.memberId) },
    note: parseReversalNote(req.body),
    restock: (req.body as { restock?: unknown } | undefined)?.restock !== false,
  });
  res.json({ manual_sale: await manualSaleDetail(req, actor, req.params.id), reversed });
}
