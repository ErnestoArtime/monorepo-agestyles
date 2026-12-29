import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { CatalogPimService } from "@agestyles/catalog-pim" with {
  "resolution-mode": "import",
};
import { cleanName, inUseMessage } from "../../../../lib/codifier-rules";
import { familyUsage, invalid, refuse, requireAdministrator } from "../../../../lib/codifiers";

/** One family with every version (draft, published and archived) for the administration. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve("agestylesCatalogPim") as CatalogPimService;
  const family = await service.retrieveFamily(req.params.id);
  const [versions, products] = await Promise.all([
    service.listVersions(family.id),
    familyUsage(req.scope, family.id),
  ]);
  res.json({
    catalog_family: {
      id: family.id,
      handle: family.handle,
      name: family.name,
      category_id: family.category_id,
      description: family.description,
      is_active: family.is_active,
    },
    versions,
    product_count: products,
  });
}

/** Renames a family, or stops offering it to new products (AG-243). */
export async function POST(
  req: AuthenticatedMedusaRequest<{ name?: unknown; is_active?: unknown }>,
  res: MedusaResponse,
) {
  requireAdministrator(req);
  const { name, is_active } = req.body ?? {};
  const change: { name?: string; is_active?: boolean } = {};
  if (name !== undefined) {
    change.name = cleanName(name);
    if (change.name.length < 2 || change.name.length > 120)
      invalid("El nombre de la familia lleva entre 2 y 120 letras: revísalo.");
  }
  if (typeof is_active === "boolean") change.is_active = is_active;
  const service = req.scope.resolve("agestylesCatalogPim") as CatalogPimService;
  res.json({ catalog_family: await service.updateFamily(req.params.id, change) });
}

/** Deletes a family that no product uses, with its versions (AG-243). */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const service = req.scope.resolve("agestylesCatalogPim") as CatalogPimService;
  const family = await service.retrieveFamily(req.params.id);
  const products = await familyUsage(req.scope, family.id);
  if (products) refuse(inUseMessage(products, "la"));
  await service.deleteFamily(family.id);
  res.json({ id: family.id, deleted: true });
}
