import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { administeredStore } from "../../../../../../lib/administered-store";
import { readStoreProfile, writeStoreProfile } from "../../../../../../lib/store-admin";

/** Name, address, logo and description of any store (AG-253). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ profile: await readStoreProfile(req.scope, administeredStore(req)) });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ profile: await writeStoreProfile(req.scope, administeredStore(req), req.body) });
}
