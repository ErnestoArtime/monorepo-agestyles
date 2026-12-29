import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import {
  createCoupon,
  deleteCoupon,
  editCoupon,
  listCoupons,
  setCouponState,
} from "../../../../lib/coupons";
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

/**
 * Creates a coupon, or pauses/resumes one when the body is `{ code, active }`. With `action` it
 * edits, archives, takes out of the archive or deletes the one of that code (AG-250).
 */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<
    string,
    unknown
  >;
  const { code, action, active } = body;
  const change = {
    edit: () => editCoupon(req.scope, actor.sellerId, body),
    archive: () =>
      setCouponState(req.scope, actor.sellerId, code, { active: false, archived: true }),
    // Paused, so taking it out does not start discounting by itself.
    unarchive: () =>
      setCouponState(req.scope, actor.sellerId, code, { active: false, archived: false }),
    delete: () => deleteCoupon(req.scope, actor.sellerId, code),
  };
  if (action !== undefined && !Object.keys(change).includes(String(action)))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Esa acción no existe.");
  const coupons =
    action !== undefined
      ? await change[action as keyof typeof change]()
      : typeof active === "boolean" && body.kind === undefined
        ? await setCouponState(req.scope, actor.sellerId, code, { active })
        : await createCoupon(req.scope, actor.sellerId, body);
  res.json({ coupons, can_edit: true });
}
