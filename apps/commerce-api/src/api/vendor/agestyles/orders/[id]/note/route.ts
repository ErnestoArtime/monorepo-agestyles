import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderActor } from "../../../../../../lib/order-actor";
import { readOrderNote, saveOrderNote } from "../../../../../../lib/order-edit";

/** The store's own note about an order (AG-251). The buyer never receives it. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = orderActor(req, "view");
  res.json({ note: await readOrderNote(req.scope, sellerId, req.params.id) });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actor = orderActor(req, "edit");
  res.json({ note: await saveOrderNote(req.scope, actor, req.params.id, req.body) });
}
