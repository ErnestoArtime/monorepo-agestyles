import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getStoreApplication, saveStoreApplication } from "../../../../lib/merchant-onboarding";

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.json(await getStoreApplication(req));
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.json(await saveStoreApplication(req));
}
