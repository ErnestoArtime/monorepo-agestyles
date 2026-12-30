import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { administeredStore } from "../../../../../lib/administered-store";
import { storeSummary } from "../../../../../lib/store-admin";

type Auth = {
  retrieveAuthIdentity(id: string): Promise<{ app_metadata?: Record<string, unknown> | null }>;
};

/** The figures and links of a store's card (AG-253), and what the administrator is in it. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellerId = administeredStore(req);
  const { app_metadata: mine } = await (
    req.scope.resolve("auth") as unknown as Auth
  ).retrieveAuthIdentity(req.auth_context.auth_identity_id);
  res.json({ store: await storeSummary(req.scope, sellerId, mine?.member_id) });
}
