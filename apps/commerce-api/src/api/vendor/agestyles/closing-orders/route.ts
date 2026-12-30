import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { openOrders, suspendedStore } from "../../../../lib/closing-orders";

/** Mercur's middleware refuses a suspended store: `suspendedStore` checks the member instead. */
export const AUTHENTICATE = false;

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, store, can_cancel } = await suspendedStore(req, "view");
  res.json({ store, can_cancel, orders: await openOrders(req.scope, sellerId) });
}
