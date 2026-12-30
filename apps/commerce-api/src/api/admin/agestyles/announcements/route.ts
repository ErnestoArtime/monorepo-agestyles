import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireAdministrator } from "../../../../lib/codifiers";
import { announce } from "../../../../lib/store-admin";

/** A notice for the stores, in their inbox and on their phones (AG-253). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.json(await announce(req.scope, req.body));
}
