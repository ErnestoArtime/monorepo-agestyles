import type { MedusaResponse } from "@medusajs/framework/http";
import {
  addCustomer,
  listCustomers,
  requireOrders,
  type CustomersRequest,
} from "../../../../lib/store-customers";

/** «Clientes» of the selected store (AG-227): search, order and pages, from its own orders. */
export async function GET(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "view");
  res.setHeader("cache-control", "private, no-store");
  res.json(await listCustomers(req.scope, sellerId, req.query as Record<string, unknown>));
}

/** Somebody added by hand; a later purchase with that phone joins the same entry. */
export async function POST(req: CustomersRequest, res: MedusaResponse) {
  const sellerId = requireOrders(req, "edit");
  res.json(await addCustomer(req.scope, sellerId, req.body));
}
