import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { changeBuyerPassword } from "../../../../../lib/my-account";

/** The signed-in buyer changes the password, with the current one (AG-304). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "no-store");
  res.json(await changeBuyerPassword(req));
}
