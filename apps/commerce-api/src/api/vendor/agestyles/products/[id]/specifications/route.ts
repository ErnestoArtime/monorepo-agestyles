import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import type { CatalogPimService } from "@agestyles/catalog-pim" with {
  "resolution-mode": "import",
};
import type { CatalogField, CatalogSpecificationValues } from "@agestyles/domain/catalog-pim" with {
  "resolution-mode": "import",
};
import { categoryTree } from "../../../../../../lib/category-requests";
import {
  queryGraph,
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../../../lib/vendor-commissions";

/**
 * Características de un producto de esta tienda según la familia de su categoría (AG-28).
 * La tienda solo ve y edita sus propios productos (los que tiene en oferta); los valores se
 * validan en el servidor contra la versión publicada de la familia.
 */

type CatalogRules = {
  validateCatalogSpecifications(
    fields: CatalogField[],
    values: CatalogSpecificationValues,
  ): Record<string, string>;
};
let rules: Promise<CatalogRules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/catalog-pim") as unknown as Promise<CatalogRules>);

type ProductRecord = { id: string; metadata: Record<string, unknown> | null };
type ProductService = {
  retrieveProduct(id: string, config?: Record<string, unknown>): Promise<ProductRecord>;
  updateProducts(id: string, data: Record<string, unknown>): Promise<ProductRecord>;
};

async function ownProduct(req: CommissionRequest, sellerId: string, productId: string) {
  const { data } = await queryGraph(req).graph({
    entity: "offer",
    fields: ["product_id", "product.id", "product.categories.id"],
    filters: { seller_id: sellerId, product_id: productId },
  });
  const offer = (data as { product?: { id: string; categories?: { id: string }[] } | null }[])[0];
  if (!offer?.product) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  }
  return offer.product;
}

/** Version already saved on the product, else the published one of the nearest category family. */
async function resolveVersion(
  req: CommissionRequest,
  pim: CatalogPimService,
  metadata: Record<string, unknown> | null,
  categoryIds: string[],
) {
  const saved = metadata?.catalog_family_version_id;
  if (typeof saved === "string") {
    const version = await pim.getVersionById(saved);
    if (version) return version;
  }
  const families = await pim.listFamilies();
  const byCategory = new Map(families.filter((f) => f.is_active).map((f) => [f.category_id, f]));
  const parents = new Map(
    (await categoryTree(req.scope)).map((category) => [category.id, category.parent_category_id]),
  );
  for (const start of categoryIds) {
    for (let id: string | null | undefined = start, depth = 0; id && depth < 8; depth += 1) {
      const family = byCategory.get(id);
      if (family) {
        const version = await pim.getPublishedVersion(family.id);
        if (version) return version;
      }
      id = parents.get(id);
    }
  }
  return null;
}

export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const product = await ownProduct(req, actor.sellerId, req.params.id);
  const pim = req.scope.resolve("agestylesCatalogPim") as CatalogPimService;
  const products = req.scope.resolve(Modules.PRODUCT) as unknown as ProductService;
  const record = await products.retrieveProduct(product.id, { select: ["id", "metadata"] });
  const version = await resolveVersion(
    req,
    pim,
    record.metadata,
    (product.categories ?? []).map((category) => category.id),
  );
  if (!version) return res.json({ family: null, fields: [], specifications: {}, can_edit: false });
  const family = await pim.retrieveFamily(version.family_id);
  res.json({
    family: { id: family.id, name: family.name },
    version_id: version.id,
    fields: version.fields,
    specifications:
      (record.metadata?.catalog_specifications as Record<string, string> | undefined) ?? {},
    can_edit: actor.isManager,
  });
}

export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  const product = await ownProduct(req, actor.sellerId, req.params.id);
  const pim = req.scope.resolve("agestylesCatalogPim") as CatalogPimService;
  const products = req.scope.resolve(Modules.PRODUCT) as unknown as ProductService;
  const record = await products.retrieveProduct(product.id, { select: ["id", "metadata"] });
  const version = await resolveVersion(
    req,
    pim,
    record.metadata,
    (product.categories ?? []).map((category) => category.id),
  );
  if (!version) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "La categoría de este producto aún no tiene familia de características.",
    );
  }
  const body = (req.body ?? {}) as { specifications?: unknown };
  const values = body.specifications;
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Faltan las características.");
  }
  let specifications: Record<string, string>;
  try {
    const { validateCatalogSpecifications } = await loadRules();
    specifications = validateCatalogSpecifications(
      version.fields,
      values as CatalogSpecificationValues,
    );
  } catch (error) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      error instanceof Error ? error.message : "Características no válidas.",
    );
  }
  await products.updateProducts(product.id, {
    metadata: {
      ...(record.metadata ?? {}),
      catalog_family_id: version.family_id,
      catalog_family_version_id: version.id,
      catalog_specifications: specifications,
    },
  });
  res.json({ specifications, version_id: version.id });
}
