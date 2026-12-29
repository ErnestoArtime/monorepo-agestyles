import type { MedusaResponse } from "@medusajs/framework/http";
import {
  buildSalesReport,
  parseSalesFilters,
  salesServiceFilters,
  type SaleRecord,
} from "@agestyles/sales-commissions";
import {
  commissionsService,
  requireManager,
  scopedAgentId,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../lib/vendor-commissions";
import { analyticsPeriod } from "../../../../../lib/analytics-period";

const MAX_REPORT_SALES = 10_000;

/**
 * Managers' report for a period (default: last 30 days): daily revenue, agent ranking and
 * best-selling products of the store's agent sales. Reversed sales are excluded.
 */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const filters = parseSalesFilters(req.query as Record<string, unknown>);
  const { from, to } = analyticsPeriod(
    { from: filters.from?.toISOString(), to: filters.to?.toISOString() },
    new Date(),
    await import("@agestyles/domain/havana"),
  );
  const agentId = scopedAgentId(actor, req.query.agent_id);
  const sales = await commissionsService(req).listAgentSales(
    { ...salesServiceFilters(actor.sellerId, { ...filters, from, to }, agentId), status: "paid" },
    { order: { created_at: "DESC", id: "DESC" }, take: MAX_REPORT_SALES + 1 },
  );
  res.json({
    from: from.toISOString(),
    to: to.toISOString(),
    truncated: sales.length > MAX_REPORT_SALES,
    report: buildSalesReport(sales.slice(0, MAX_REPORT_SALES) as unknown as SaleRecord[]),
  });
}
