import type { MedusaResponse } from "@medusajs/framework/http";
import { listOfferCupPrices, setOfferCupPrices } from "../../../../lib/store-currency";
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

/** Only the owner or the store's administration. One offer, or several in `prices` (AG-250). */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const body = (req.body ?? {}) as {
    offer_id?: unknown;
    cup_price?: unknown;
    prices?: { offer_id: unknown; cup_price: unknown }[];
  };
  const prices = Array.isArray(body.prices)
    ? body.prices.map((row) => ({ offer_id: row?.offer_id, cup_price: row?.cup_price }))
    : [{ offer_id: body.offer_id, cup_price: body.cup_price }];
  res.json({
    offers: await setOfferCupPrices(req.scope, actor.sellerId, prices),
    can_edit: true,
  });
}
