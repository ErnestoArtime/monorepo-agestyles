import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { adminRecipient } from "../../../../lib/notifications";
import { demandResponse, setWatchedResponse } from "../../../../lib/restock-alerts";
import { sellableVariants } from "../../../../lib/storefront-catalog";

/** Administración → «Agotados y avisos» (AG-164): sold-out products and how much they are wanted. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  adminRecipient(req);
  res.json(await demandResponse(req.scope, await sellableVariants(req.scope)));
}

/** Keeps a product on show when it is sold out, with «Avísame», or hides it again. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await setWatchedResponse(req.scope, adminRecipient(req).recipient_id, req.body));
}
