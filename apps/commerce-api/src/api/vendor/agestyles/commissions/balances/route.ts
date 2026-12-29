import type { MedusaResponse } from "@medusajs/framework/http";
import { agentBalances } from "../../../../../lib/agent-payments";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../lib/vendor-commissions";

/** The balance of every agent of the store, for who pays them (AG-252). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  res.setHeader("cache-control", "private, no-store");
  res.json({ balances: await agentBalances(req.scope, actor.sellerId) });
}
