import type { MedusaResponse } from "@medusajs/framework/http";
import { manualSaleDetail } from "../../../../../lib/manual-sales";
import {
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../lib/vendor-commissions";

/** One manual sale of the store (AG-252). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.setHeader("cache-control", "private, no-store");
  res.json({ manual_sale: await manualSaleDetail(req, actor, req.params.id) });
}
