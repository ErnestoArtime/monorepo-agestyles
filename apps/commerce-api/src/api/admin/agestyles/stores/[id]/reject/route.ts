import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { administeredStore } from "../../../../../../lib/administered-store";
import { rejectStoreApplication } from "../../../../../../lib/merchant-onboarding";

/** Sends an application back with what has to be corrected (AG-253). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await rejectStoreApplication(req.scope, administeredStore(req), req.body));
}
