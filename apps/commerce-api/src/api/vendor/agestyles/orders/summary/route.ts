import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../../lib/order-actor";
import { pendingOrders } from "../../../../../lib/order-list";

/** How many orders wait to be prepared, delivered and collected (AG-251). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = orderActor(req, "view");
  res.json({ summary: await pendingOrders(req.scope, sellerId) });
}
