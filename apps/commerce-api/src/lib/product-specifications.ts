import { productAccess } from "./product-ownership";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import {
  catalogPim,
  resolveFamilyVersion,
  validateSpecifications,
} from "./catalog-family-resolution";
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
  const access = await productAccess(req.scope, actor.sellerId, actor.memberId, productId);
  const { data } = await queryGraph(req).graph(
    access.exclusive
      ? {
          entity: "product",
          fields: ["id", "categories.id"],
          filters: { id: productId },
        }
      : {
          entity: "offer",
          fields: ["product_id", "product.id", "product.categories.id"],
          filters: { seller_id: actor.sellerId, product_id: productId },
        },
  );
  type Product = { id: string; categories?: { id: string }[] };
  const product = access.exclusive
    ? (data[0] as Product)
    : (data[0] as { product?: Product } | undefined)?.product;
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
  // The owner and the store's administration, only on what is exclusive of this store (AG-247).
  return { actor, canEdit: access.exclusive && actor.isManager, products, record, version, load };
}

/** What the sheet of the product shows: the fields of its family and the values it has. */
export async function specificationsView(req: SpecificationRequest, productId: string) {
  const { canEdit, record, version } = await readSpecifications(req, productId);
  if (!version) return { family: null, fields: [], specifications: {}, can_edit: false };
  const family = await catalogPim(req.scope).retrieveFamily(version.family_id);
  return {
    family: { id: family.id, name: family.name },
    version_id: version.id,
    fields: version.fields,
    specifications:
      (record.metadata?.catalog_specifications as Record<string, string> | undefined) ?? {},
    can_edit: canEdit,
  };
}

/** Validates the values against the family and returns the function that writes them. */
export async function prepareSpecifications(
  req: SpecificationRequest,
  productId: string,
  values: unknown,
) {
  const { actor, canEdit, products, version, load } = await readSpecifications(req, productId);
  requireManager(actor);
  if (!canEdit)
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo se pueden modificar las características de los productos exclusivos de tu tienda.",
    );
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
