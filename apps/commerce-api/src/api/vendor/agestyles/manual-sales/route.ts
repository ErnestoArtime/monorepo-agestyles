import type { MedusaResponse } from "@medusajs/framework/http";
import {
  commissionsService,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";
import { agentNames, ownSales } from "../../../../lib/manual-sales";

/** Manual sales of the store, in any plan (AG-252); an agent sees only their own. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 20, 1), 100);
  const offset = Math.max(Math.trunc(Number(req.query.offset)) || 0, 0);
  const [rows, count] = await commissionsService(req).listAndCountAgentSales(
    { seller_id: actor.sellerId, source: "manual", ...ownSales(actor) },
    { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset },
  );
  const names = await agentNames(req, actor);
  res.setHeader("cache-control", "private, no-store");
  res.json({
    manual_sales: rows.map(
      ({ id, agent_id, created_at, payment_method, status, total, lines }) => ({
        id,
        seller: names(agent_id),
        created_at,
        payment_method,
        status,
        total: Number(total),
        lines,
      }),
    ),
    count,
    limit,
    offset,
  });
}
