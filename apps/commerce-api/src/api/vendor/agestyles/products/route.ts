import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, ProductStatus } from "@medusajs/framework/utils";
import { VendorCreateProduct } from "@mercurjs/core/api/vendor/products/validators";
import { createProductsWorkflow } from "@mercurjs/core/workflows";
import { freeHandle } from "../../../../lib/product-handle";
import { isStoreOwner } from "../../../../lib/product-ownership";
import { requireProductCreationWithinPlan } from "../../../../lib/plans";
import {
  resolveFamilyVersion,
  validateSpecifications,
} from "../../../../lib/catalog-family-resolution";

type ProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string };
  permissions_enforced?: boolean;
};

const createProductSchema = VendorCreateProduct();

export async function POST(req: ProductRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  const right = req.permissions?.products;
  if (req.permissions_enforced !== true || (right !== "edit" && right !== "manage")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite crear productos.");
  }

  // Characteristics of the category's family (AG-124), validated before anything is created.
  // Mercur's schema is strict, so they are taken out of the body before it is checked.
  const { specifications: rawSpecifications, ...body } = (req.body ?? {}) as Record<
    string,
    unknown
  >;
  const parsed = createProductSchema.safeParse(body);
  if (!parsed.success || typeof parsed.data.title !== "string" || !parsed.data.title.trim()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la ficha.");
  }
  const title = parsed.data.title.trim();
  const product = parsed.data;
  delete product.additional_data;
  await requireProductCreationWithinPlan(req.scope, sellerId, product);

  let familyMetadata: Record<string, unknown> = {};
  if (rawSpecifications !== undefined && rawSpecifications !== null) {
    const categories = (product as { categories?: { id: string }[] | null }).categories ?? [];
    const categoryIds = categories.map((category) => category.id);
    const version = categoryIds.length
      ? await resolveFamilyVersion(req.scope, null, categoryIds)
      : null;
    if (!version) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "La categoría elegida no tiene características.",
      );
    }
    familyMetadata = {
      catalog_family_id: version.family_id,
      catalog_family_version_id: version.id,
      catalog_specifications: await validateSpecifications(version.fields, rawSpecifications),
    };
  }

  const publish =
    right === "manage" && (await isStoreOwner(req.scope, sellerId, req.auth_context.actor_id));
  const handle = await freeHandle(req.scope, (product as { handle?: string }).handle ?? title);
  const {
    result: [created],
  } = await createProductsWorkflow(req.scope).run({
    input: {
      created_by: sellerId,
      products: [
        {
          ...product,
          title,
          handle,
          ...(Object.keys(familyMetadata).length
            ? {
                metadata: {
                  ...((product as { metadata?: Record<string, unknown> | null }).metadata ?? {}),
                  ...familyMetadata,
                },
              }
            : {}),
          status: publish ? ProductStatus.PUBLISHED : ProductStatus.PROPOSED,
          seller_ids: [sellerId],
        },
      ],
    },
  });
  res.status(201).json({ product: { id: created.id, status: created.status } });
}
