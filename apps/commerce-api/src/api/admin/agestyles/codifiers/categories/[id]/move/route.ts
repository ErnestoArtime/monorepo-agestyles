import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { requireAdministrator } from "../../../../../../../lib/codifiers";
import { moveCategoryProducts } from "../../../../../../../lib/category-move";

/** `{ to }`: puts every product of the category in another one, so it can be deleted (AG-254). */
export async function POST(req: AuthenticatedMedusaRequest<{ to?: unknown }>, res: MedusaResponse) {
  requireAdministrator(req);
  res.json({ moved: await moveCategoryProducts(req.scope, req.params.id, req.body?.to) });
}
