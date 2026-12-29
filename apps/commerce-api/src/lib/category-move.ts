import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows";
import { resolveFamilyVersion } from "./catalog-family-resolution";
import { familyMetadata, type FamilyField } from "./product-category-rules";
import { clearCatalogCache } from "./storefront-catalog";

type Product = {
  id: string;
  metadata?: Record<string, unknown> | null;
  categories?: { id: string }[] | null;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: unknown[] }>;
};
const BATCH = 50;

/**
 * Changes the category of every product of `from`, whatever its state (AG-254). Its
 * characteristics follow the family of the new one, as when a store changes it. Repeating it after
 * a failure goes on with those that were left.
 */
export async function moveCategoryProducts(scope: MedusaContainer, from: string, to: unknown) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  if (typeof to !== "string" || !to || to === from)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige otra categoría.");
  return scope.resolve(Modules.LOCKING).execute(
    `agestyles-category-move:${from}`,
    async () => {
      const { data } = await query.graph({
        entity: "product_category",
        fields: ["id", "products.id", "products.metadata", "products.categories.id"],
        filters: { id: [from, to] },
      });
      const categories = data as { id: string; products?: Product[] }[];
      const source = categories.find(({ id }) => id === from);
      if (!source || !categories.some(({ id }) => id === to))
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa categoría ya no existe.");
      const products = source.products ?? [];
      if (!products.length) return 0;
      const found = await resolveFamilyVersion(scope, null, [to]);
      const version = found && {
        id: found.id,
        family_id: found.family_id,
        fields: found.fields as FamilyField[],
      };
      for (let start = 0; start < products.length; start += BATCH)
        await updateProductsWorkflow(scope).run({
          input: {
            products: products.slice(start, start + BATCH).map((product) => ({
              id: product.id,
              category_ids: [
                ...new Set([
                  ...(product.categories ?? []).map(({ id }) => id).filter((id) => id !== from),
                  to,
                ]),
              ],
              metadata: familyMetadata(product.metadata ?? null, version),
            })),
          },
        });
      clearCatalogCache();
      return products.length;
    },
    { timeout: 25 },
  );
}
