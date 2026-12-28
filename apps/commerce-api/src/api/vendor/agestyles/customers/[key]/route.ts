import type { MedusaResponse } from "@medusajs/framework/http";
import {
  customerDetail,
  requireOrders,
  saveNote,
  type CustomersRequest,
} from "../../../../../lib/store-customers";

/** One buyer of the selected store with the orders placed in it (AG-227). */
export async function GET(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "view");
  res.setHeader("cache-control", "private, no-store");
  res.json(await customerDetail(req.scope, sellerId, req.params.key));
}

/** The store's private note about this buyer. */
export async function POST(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "edit");
  res.json(await saveNote(req.scope, sellerId, req.params.key, req.body));
}
