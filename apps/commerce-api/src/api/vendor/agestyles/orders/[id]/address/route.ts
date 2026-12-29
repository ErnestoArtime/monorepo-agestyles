import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../../../lib/order-actor";
import { correctContact } from "../../../../../../lib/order-edit";

/** Corrects who receives the order, their phone and the address until it is delivered (AG-251). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actor = orderActor(req, "edit");
  const changed = await correctContact(req.scope, actor, req.params.id, req.body);
  res.json({ order_id: req.params.id, changed });
}
