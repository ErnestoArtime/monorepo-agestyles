import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { customerRecipient } from "../../../../../lib/notifications";
import { cancelResponse } from "../../../../../lib/restock-alerts";

export const AUTHENTICATE = true;

/** Stop waiting for an option (idempotent). */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await cancelResponse(req.scope, customerRecipient(req).recipient_id, req.params.id));
}
