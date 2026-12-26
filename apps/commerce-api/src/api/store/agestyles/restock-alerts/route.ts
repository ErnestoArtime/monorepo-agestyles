import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { customerRecipient } from "../../../../lib/notifications";
import { pendingResponse, requestResponse } from "../../../../lib/restock-alerts";

export const AUTHENTICATE = true;

/** AG-164: what the signed-in customer is waiting for (the identity comes from the session). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "no-store");
  res.json(await pendingResponse(req.scope, customerRecipient(req).recipient_id));
}

/** «Avísame cuando vuelva» for one option of a product (idempotent). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await requestResponse(req.scope, customerRecipient(req).recipient_id, req.body));
}
