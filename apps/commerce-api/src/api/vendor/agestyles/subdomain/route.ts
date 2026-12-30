import type { MedusaResponse } from "@medusajs/framework/http";
import { notifyAdmins, notifySafely, sellerName } from "../../../../lib/notifications";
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
  const name = await requestSubdomain(
    req.scope,
    actor.sellerId,
    (req.body as { name?: unknown } | null)?.name,
  );
  await notifySafely("subdomain requested", async () =>
    notifyAdmins(req.scope, {
      event_code: "admin_subdomain_request",
      params: { store: await sellerName(req.scope, actor.sellerId), name },
      // Asking again for the same name on the same day says nothing new.
      key: ["subdomain_request", actor.sellerId, name, new Date().toISOString().slice(0, 10)],
    }),
  );
  res.json({
    ...(await readStoreSubdomain(req.scope, actor.sellerId, DOMAIN)),
    can_edit: true,
  });
}
