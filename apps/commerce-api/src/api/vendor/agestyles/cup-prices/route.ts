import type { MedusaResponse } from "@medusajs/framework/http";
import { listOfferCupPrices, setOfferCupPrice } from "../../../../lib/store-currency";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** AG-78: fixed CUP prices of the store's own offers (offer id → CUP per unit). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({
    offers: await listOfferCupPrices(req.scope, actor.sellerId),
    can_edit: actor.isManager,
  });
}

/** Only the owner or the store's administration. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const body = (req.body ?? {}) as { offer_id?: unknown; cup_price?: unknown };
  res.json({
    offers: await setOfferCupPrice(req.scope, actor.sellerId, body.offer_id, body.cup_price),
    can_edit: true,
  });
}
