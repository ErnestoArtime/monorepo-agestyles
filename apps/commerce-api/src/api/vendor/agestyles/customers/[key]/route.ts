import type { MedusaResponse } from "@medusajs/framework/http";
import {
  customerDetail,
  editCustomer,
  removeCustomer,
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

/** The store's private note about this buyer, or the name and phone of one added by hand. */
export async function POST(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "edit");
  const body = (req.body ?? {}) as { name?: unknown; phone?: unknown };
  const save = body.name === undefined && body.phone === undefined ? saveNote : editCustomer;
  res.json(await save(req.scope, sellerId, req.params.key, req.body));
}

/** Forgets somebody the store added by hand (AG-252). */
export async function DELETE(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "edit");
  await removeCustomer(req.scope, sellerId, req.params.key);
  res.json({ deleted: true });
}
