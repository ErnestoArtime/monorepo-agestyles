import { MedusaError, Modules } from "@medusajs/framework/utils";
import { resolveFamilyVersion, validateSpecifications } from "./catalog-family-resolution";
import {
  queryGraph,
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "./vendor-commissions";

export type SpecificationRequest = CommissionRequest;
type ProductRecord = { id: string; metadata: Record<string, unknown> | null };
type ProductService = {
  retrieveProduct(id: string, config?: Record<string, unknown>): Promise<ProductRecord>;
  updateProducts(id: string, data: Record<string, unknown>): Promise<ProductRecord>;
};

/** Family version and stored values of one of this store's products (those it has on offer). */
export async function readSpecifications(req: SpecificationRequest, productId: string) {
  const actor = await resolveCommissionActor(req);
  const { data } = await queryGraph(req).graph({
    entity: "offer",
    fields: ["product_id", "product.id", "product.categories.id"],
    filters: { seller_id: actor.sellerId, product_id: productId },
  });
  const product = (data as { product?: { id: string; categories?: { id: string }[] } | null }[])[0]
    ?.product;
  if (!product) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  }
  const products = req.scope.resolve(Modules.PRODUCT) as unknown as ProductService;
  const load = () => products.retrieveProduct(product.id, { select: ["id", "metadata"] });
  const record = await load();
  const version = await resolveFamilyVersion(
    req.scope,
    record.metadata,
    (product.categories ?? []).map((category) => category.id),
  );
  return { actor, products, record, version, load };
}

/** Validates the values against the family and returns the function that writes them. */
export async function prepareSpecifications(
  req: SpecificationRequest,
  productId: string,
  values: unknown,
) {
  const { actor, products, version, load } = await readSpecifications(req, productId);
  requireManager(actor);
  if (!version) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "La categoría de este producto aún no tiene familia de características.",
    );
  }
  const specifications = await validateSpecifications(version.fields, values);
  return async () => {
    // Read again: the edit of a draft may have touched the product in between.
    const { metadata } = await load();
    await products.updateProducts(productId, {
      metadata: {
        ...(metadata ?? {}),
        catalog_family_id: version.family_id,
        catalog_family_version_id: version.id,
        catalog_specifications: specifications,
      },
    });
    return { specifications, version_id: version.id };
  };
}
