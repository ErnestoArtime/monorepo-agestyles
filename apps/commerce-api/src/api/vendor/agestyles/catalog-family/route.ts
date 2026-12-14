import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { catalogPim, resolveFamilyVersion } from "../../../../lib/catalog-family-resolution";

/**
 * Characteristics a new product of this category can carry (AG-124): the published version
 * of the family of the category or its nearest ancestor. Lets «Nuevo producto» ask for them
 * before the product exists; creation validates them again on the server.
 */
export async function GET(
  req: AuthenticatedMedusaRequest & { seller_context?: { seller_id?: string } },
  res: MedusaResponse,
) {
  if (!req.seller_context?.seller_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  const categoryId = typeof req.query.category_id === "string" ? req.query.category_id : "";
  if (!/^pcat_[A-Za-z0-9]+$/.test(categoryId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige una categoría.");
  }
  const version = await resolveFamilyVersion(req.scope, null, [categoryId]);
  if (!version) return res.json({ family: null, version_id: null, fields: [] });
  const family = await catalogPim(req.scope).retrieveFamily(version.family_id);
  res.json({
    family: { id: family.id, name: family.name },
    version_id: version.id,
    fields: version.fields,
  });
}
