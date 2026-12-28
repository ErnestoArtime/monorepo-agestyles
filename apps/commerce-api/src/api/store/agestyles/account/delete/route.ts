import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { deleteOwnAccount } from "../../../../../lib/account-deletion";

/** The signed-in buyer deletes their own account, confirming with the password (AG-215). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await deleteOwnAccount(req.scope, {
    customerId: req.auth_context.actor_id,
    authIdentityId: req.auth_context.auth_identity_id,
    password: (req.body as { password?: unknown } | null)?.password,
  });
  res.setHeader("cache-control", "no-store");
  res.json({ deleted: true });
}
