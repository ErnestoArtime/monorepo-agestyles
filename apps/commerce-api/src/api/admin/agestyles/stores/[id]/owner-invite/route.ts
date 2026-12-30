import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { administeredStore } from "../../../../../../lib/administered-store";
import { parseEmail } from "../../../../../../lib/store-admin";
import { inviteOwner } from "../../../../../../lib/store-membership";

/** Invites again who will own a store that still has nobody (AG-253). */
export async function POST(
  req: AuthenticatedMedusaRequest<{ email?: unknown }>,
  res: MedusaResponse,
) {
  const sellerId = administeredStore(req as AuthenticatedMedusaRequest);
  res.setHeader("Cache-Control", "no-store");
  res.json(await inviteOwner(req.scope, sellerId, parseEmail(req.body?.email)));
}
