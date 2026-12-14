import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import {
  catalogPim,
  resolveFamilyVersion,
  validateSpecifications,
} from "../../../../../../lib/catalog-family-resolution";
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

export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const product = await ownProduct(req, actor.sellerId, req.params.id);
  const products = req.scope.resolve(Modules.PRODUCT) as unknown as ProductService;
  const record = await products.retrieveProduct(product.id, { select: ["id", "metadata"] });
  const version = await resolveFamilyVersion(
    req.scope,
    record.metadata,
    (product.categories ?? []).map((category) => category.id),
  );
  if (!version) return res.json({ family: null, fields: [], specifications: {}, can_edit: false });
  const family = await catalogPim(req.scope).retrieveFamily(version.family_id);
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
  const products = req.scope.resolve(Modules.PRODUCT) as unknown as ProductService;
  const record = await products.retrieveProduct(product.id, { select: ["id", "metadata"] });
  const version = await resolveFamilyVersion(
    req.scope,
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
  const specifications = await validateSpecifications(version.fields, body.specifications);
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
