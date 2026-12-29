import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { changePassword } from "../../../../../lib/my-account";

/** Changes the password with the current one and closes the other devices (AG-257). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const tokens = await changePassword(req);
  res.setHeader("cache-control", "no-store");
  res.json({ tokens });
}
