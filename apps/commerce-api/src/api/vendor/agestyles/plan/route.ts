import type { MedusaResponse } from "@medusajs/framework/http";
import { readStoreAccess } from "../../../../lib/plans";
import { resolveCommissionActor, type CommissionRequest } from "../../../../lib/vendor-commissions";

/** What the selected store's plan includes (AG-82); any member may read it. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({ access: await readStoreAccess(req.scope, actor.sellerId) });
}
