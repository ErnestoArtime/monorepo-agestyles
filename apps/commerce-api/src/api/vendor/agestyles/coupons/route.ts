import type { MedusaResponse } from "@medusajs/framework/http";
import { createCoupon, listCoupons, setCouponActive } from "../../../../lib/coupons";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** The store's coupons (AG-80). Anyone of the store can read them; managers change them. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({ coupons: await listCoupons(req.scope, actor.sellerId), can_edit: actor.isManager });
}

/** Creates a coupon, or pauses/resumes one when the body is `{ code, active }`. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const body = (req.body ?? {}) as { code?: unknown; active?: unknown; kind?: unknown };
  const coupons =
    typeof body.active === "boolean" && body.kind === undefined
      ? await setCouponActive(req.scope, actor.sellerId, body.code, body.active)
      : await createCoupon(req.scope, actor.sellerId, req.body);
  res.json({ coupons, can_edit: true });
}
