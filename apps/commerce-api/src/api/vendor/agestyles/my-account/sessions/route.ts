import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { closeOtherSessions } from "../../../../../lib/my-account";

/** Closes this account on every other device (AG-257). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const tokens = await closeOtherSessions(req);
  res.setHeader("cache-control", "no-store");
  res.json({ tokens });
}
