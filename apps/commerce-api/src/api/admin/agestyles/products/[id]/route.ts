import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { editAdminProduct, readAdminProduct } from "../../../../../lib/admin-products";
import { requireAdministrator } from "../../../../../lib/codifiers";

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  res.json({ product: await readAdminProduct(req.scope, req.params.id) });
}

/** `{ title?, description?, category_id?, brand_value_id? }`, applied at once. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const { id } = req.params;
  const { changed } = await editAdminProduct(req.scope, req.auth_context.actor_id, id, req.body);
  res.json({ changed, product: await readAdminProduct(req.scope, id) });
}
