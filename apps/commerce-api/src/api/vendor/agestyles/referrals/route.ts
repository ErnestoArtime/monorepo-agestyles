import type { MedusaResponse } from "@medusajs/framework/http";
import { listReferrals } from "../../../../lib/referrals";
import { resolveCommissionActor, type CommissionRequest } from "../../../../lib/vendor-commissions";

const BUSINESS_WEB = process.env.AGESTYLES_BUSINESS_WEB_URL || "https://negocio.eav-labs.com";

/** The invitation link of the store and the stores it invited (AG-80). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json(await listReferrals(req.scope, actor.sellerId, BUSINESS_WEB));
}
