import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { resolveFamilyVersion } from "./catalog-family-resolution";
import { familyMetadata, type FamilyField } from "./product-category-rules";

/**
 * The category somebody chose for a product (AG-249) and what its characteristics become: they
 * belong to the family of the category, so only the ones the new family also has are kept.
 */
export async function categoryEdit(
  scope: MedusaContainer,
  metadata: Record<string, unknown> | null,
  categoryId: string,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "is_active", "is_internal"],
    filters: { id: categoryId },
  });
  const category = data[0] as
    { id: string; name: string; is_active?: boolean; is_internal?: boolean } | undefined;
  if (!category || category.is_active === false || category.is_internal)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige una categoría de la lista.");
  const version = await resolveFamilyVersion(scope, null, [categoryId]);
  return {
    category: { id: category.id, name: category.name },
    metadata: familyMetadata(
      metadata,
      version && {
        id: version.id,
        family_id: version.family_id,
        fields: version.fields as FamilyField[],
      },
    ),
  };
}
