import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireAdministrator } from "../../../../lib/codifiers";
import { rejectedApplications } from "../../../../lib/merchant-onboarding";
import { createStoreFor, storeContacts } from "../../../../lib/store-admin";

/**
 * What Mercur's list of stores does not say: which pending ones were sent back to be corrected, and
 * wait for their owner (AG-253), and how to reach each one (AG-304).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const [rejected, contacts] = await Promise.all([
    rejectedApplications(req.scope),
    storeContacts(req.scope),
  ]);
  res.json({ rejected, contacts });
}

/** «Nueva tienda» for somebody else, who receives the invitation to own it (AG-253). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.status(201).json({ store: await createStoreFor(req.scope, req.body) });
}
