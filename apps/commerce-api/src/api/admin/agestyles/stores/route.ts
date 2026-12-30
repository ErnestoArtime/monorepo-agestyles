import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireAdministrator } from "../../../../lib/codifiers";
import { rejectedApplications } from "../../../../lib/merchant-onboarding";
import { createStoreFor } from "../../../../lib/store-admin";

/** Pending stores sent back to be corrected: they wait for their owner (AG-253). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.json({ rejected: await rejectedApplications(req.scope) });
}

/** «Nueva tienda» for somebody else, who receives the invitation to own it (AG-253). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.status(201).json({ store: await createStoreFor(req.scope, req.body) });
}
