import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../lib/order-actor";
import { salesSummary } from "../../../../lib/sales-summary";

/** What the store sold today and this week, in any plan (AG-252). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = orderActor(req, "view");
  res.setHeader("cache-control", "private, no-store");
  res.json(await salesSummary(req.scope, sellerId));
}
