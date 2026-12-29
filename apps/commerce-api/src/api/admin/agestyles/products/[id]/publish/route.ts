import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { changeAdminVisibility } from "../../../../../../lib/admin-products";
import { requireAdministrator } from "../../../../../../lib/codifiers";

/** Puts a withdrawn product back as it was, or publishes the draft of a store. */
export async function POST(
  req: AuthenticatedMedusaRequest<{ reason?: unknown }>,
  res: MedusaResponse,
) {
  requireAdministrator(req);
  res.json(
    await changeAdminVisibility(
      req.scope,
      req.auth_context.actor_id,
      req.params.id,
      "publish",
      req.body?.reason,
    ),
  );
}
