import type { MedusaResponse } from "@medusajs/framework/http";
import { readStoreSubdomain, requestSubdomain } from "../../../../lib/store-subdomain";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

/** Base domain the stores' addresses would hang from; unset until the DNS is decided. */
const DOMAIN = process.env.AGESTYLES_STORE_DOMAIN || null;

/** The store's own address request, for its team (AG-80). */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  res.json({
    ...(await readStoreSubdomain(req.scope, actor.sellerId, DOMAIN)),
    can_edit: actor.isManager,
  });
}

/** Only the owner or the store's administration may ask for a name. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  await requestSubdomain(req.scope, actor.sellerId, (req.body as { name?: unknown } | null)?.name);
  res.json({
    ...(await readStoreSubdomain(req.scope, actor.sellerId, DOMAIN)),
    can_edit: true,
  });
}
