import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../../../lib/order-actor";
import { reduceOrder } from "../../../../../../lib/order-edit";

/** Takes units out of an order nobody has paid nor started to prepare (AG-251). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actor = orderActor(req, "edit");
  const changed = await reduceOrder(req.scope, actor, req.params.id, req.body);
  res.json({ order_id: req.params.id, changed });
}
