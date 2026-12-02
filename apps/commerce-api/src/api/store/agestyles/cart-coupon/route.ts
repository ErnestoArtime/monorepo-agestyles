import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { applyCoupon, removeCoupons } from "../../../../lib/coupons";

/** Applies the coupon code the buyer typed to a cart (AG-80). `{ cart_id, code }`. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { cart_id?: unknown; code?: unknown };
  res.json(await applyCoupon(req.scope, { cart_id: body.cart_id, code: body.code }));
}

/** Takes the coupon off the cart: `{ cart_id }`. */
export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { cart_id?: unknown };
  res.json(await removeCoupons(req.scope, body.cart_id));
}
