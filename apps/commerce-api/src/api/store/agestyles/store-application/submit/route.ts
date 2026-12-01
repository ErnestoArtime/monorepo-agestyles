import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { submitStoreApplication } from "../../../../../lib/merchant-onboarding";

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.json(await submitStoreApplication(req));
}
