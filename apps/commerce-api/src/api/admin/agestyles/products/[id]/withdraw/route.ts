import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { changeAdminVisibility } from "../../../../../../lib/admin-products";
import { requireAdministrator } from "../../../../../../lib/codifiers";

/** Takes the product off sale with a reason; its store cannot publish it until this is undone. */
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
      "withdraw",
      req.body?.reason,
    ),
  );
}
