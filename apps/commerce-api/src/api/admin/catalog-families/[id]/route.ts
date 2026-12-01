import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { CatalogPimService } from "@agestyles/catalog-pim" with {
  "resolution-mode": "import",
};

/** One family with every version (draft, published and archived) for the administration. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve("agestylesCatalogPim") as CatalogPimService;
  const family = await service.retrieveFamily(req.params.id);
  const versions = await service.listVersions(family.id);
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
  });
}
