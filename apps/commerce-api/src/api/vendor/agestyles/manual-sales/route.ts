import type { MedusaResponse } from "@medusajs/framework/http";
import { resolveCommissionActor, type CommissionRequest } from "../../../../lib/vendor-commissions";
import { agentNames, listManualSales } from "../../../../lib/manual-sales";

/**
 * Manual sales of the store, in any plan (AG-252); an agent sees only their own. `q`, `from`, `to`,
 * `stage` and `payment` filter them as they do the online orders (AG-304).
 */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 20, 1), 100);
  const { rows, count, offset } = await listManualSales(req.scope, actor, req.query, limit);
  const names = await agentNames(req, actor);
  res.setHeader("cache-control", "private, no-store");
  res.json({
    manual_sales: rows.map(
      ({ id, agent_id, created_at, payment_method, status, total, lines, customer }) => ({
        id,
        seller: names(agent_id),
        customer: customer ?? null,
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
