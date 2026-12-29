import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../lib/order-actor";
import { listOrders } from "../../../../lib/order-list";

/**
 * The store's orders, 20 at a time (AG-251). `q` looks for the number, the buyer, the phone or an
 * article; `from`/`to` are days in Havana; `stage` and `payment` filter over all of them.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = orderActor(req, "view");
  res.json(await listOrders(req.scope, sellerId, req.query));
}
