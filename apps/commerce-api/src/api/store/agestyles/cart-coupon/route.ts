import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { applyCoupon, removeCoupons } from "../../../../lib/coupons";

function buyer(req: AuthenticatedMedusaRequest): string | null {
  const id = req.auth_context?.actor_id || null;
  if (!id && req.headers.authorization) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Tu sesión no es válida o ha caducado.");
  }
  return id;
}

/** Applies the coupon code the buyer typed to a cart (AG-80). `{ cart_id, code }`. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { cart_id?: unknown; code?: unknown };
  res.json(await applyCoupon(req.scope, { cart_id: body.cart_id, code: body.code }, buyer(req)));
}

/** Takes the coupon off the cart: `{ cart_id }`. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { cart_id?: unknown };
  res.json(await removeCoupons(req.scope, body.cart_id, buyer(req)));
}
