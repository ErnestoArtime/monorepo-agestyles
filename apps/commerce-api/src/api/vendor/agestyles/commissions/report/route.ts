import type { MedusaResponse } from "@medusajs/framework/http";
import {
  buildSalesReport,
  MAX_REPORT_DAYS,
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

const DAY = 24 * 60 * 60 * 1000;
const MAX_REPORT_SALES = 10_000;

/**
 * Managers' report for a period (default: last 30 days): daily revenue, agent ranking and
 * best-selling products of the store's agent sales. Reversed sales are excluded.
 */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const filters = parseSalesFilters(req.query as Record<string, unknown>);
  const to = filters.to ?? new Date();
  const lastDay = new Date(to).setUTCHours(0, 0, 0, 0);
  const from = new Date(
    Math.max(filters.from?.getTime() ?? lastDay - 29 * DAY, lastDay - (MAX_REPORT_DAYS - 1) * DAY),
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
