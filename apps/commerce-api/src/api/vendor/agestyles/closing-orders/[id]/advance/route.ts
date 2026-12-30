import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireOwnOrder, suspendedStore } from "../../../../../../lib/closing-orders";
import { POST as advance } from "../../../../../admin/agestyles/orders/[id]/advance/route";

export const AUTHENTICATE = false;

/** The next stage of an order the store already had, with the checks of its own order page. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await suspendedStore(req, "edit");
  await requireOwnOrder(req.scope, sellerId, req.params.id);
  await advance(req, res);
}
