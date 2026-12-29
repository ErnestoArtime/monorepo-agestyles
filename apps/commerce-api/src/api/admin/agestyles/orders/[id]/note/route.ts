import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { orderAsAdministrator, storeContact } from "../../../../../../lib/admin-orders";
import { readOrderNote, saveOrderNote } from "../../../../../../lib/order-edit";

/** The internal note of the order, shared with its store, and how to reach that store. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { orderId, sellerId } = await orderAsAdministrator(req);
  const [note, store] = await Promise.all([
    readOrderNote(req.scope, sellerId, orderId),
    storeContact(req.scope, sellerId),
  ]);
  res.json({ note, store });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { actorId, orderId, sellerId } = await orderAsAdministrator(req);
  const note = await saveOrderNote(req.scope, { sellerId, memberId: actorId }, orderId, req.body);
  res.json({ note });
}
