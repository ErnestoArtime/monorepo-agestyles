import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { paymentForCart } from "../../../../lib/store-payment";

/**
 * AG-257: how to pay the purchase just made, for its confirmation page. The cart goes in the body
 * so it is never written in a log of addresses.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { cart_id: cartId } = (req.body ?? {}) as { cart_id?: unknown };
  res.setHeader("cache-control", "private, no-store");
  res.json({ payments: await paymentForCart(req.scope, cartId, req.auth_context?.actor_id) });
}
