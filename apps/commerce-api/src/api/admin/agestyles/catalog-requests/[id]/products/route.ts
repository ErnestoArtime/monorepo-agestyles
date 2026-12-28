import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { prepareProducts } from "../../../../../../lib/catalog-prepare";

/** «Preparar la tienda»: a few rows at a time, created as drafts of the store. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await prepareProducts(req.scope, req.params.id, req.auth_context.actor_id, req.body));
}
