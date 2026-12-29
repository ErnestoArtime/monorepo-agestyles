import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { updateProductAttributesOnProductWorkflow } from "@mercurjs/core/workflows";
import { variantOptions, type CurrentProduct } from "./product-changes";

type Variants = CurrentProduct["variants"];
type Attribute = {
  id: string;
  product_option_id: string | null;
  values?: { id: string; name: string }[] | null;
};

/** The values some variant had and none has now. */
export function vacatedValues(before: Variants, after: Variants): [string, string][] {
  const values = (variants: Variants) =>
    new Set(
      (variants ?? []).flatMap((variant) =>
        Object.entries(variantOptions(variant)).map((entry) => JSON.stringify(entry)),
      ),
    );
  const now = values(after);
  return [...values(before)]
    .filter((entry) => !now.has(entry))
    .map((entry) => JSON.parse(entry) as [string, string]);
}

/**
 * Takes out of the product the sizes and colours that no variant has any more: Tienda paints the
 * values of the product, so a corrected «M» would still be offered, as sold out (AG-249).
 */
export async function dropVacatedValues(
  scope: MedusaContainer,
  productId: string,
  before: Variants,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "options.id",
      "options.title",
      "variants.options.value",
      "variants.options.option.title",
    ],
    filters: { id: productId },
  });
  const product = data[0] as unknown as
    { options?: { id: string; title: string }[]; variants?: Variants } | undefined;
  const vacated = vacatedValues(before, product?.variants);
  if (!vacated.length) return;
  const { data: attributes } = await query.graph({
    entity: "product_attribute",
    fields: ["id", "product_option_id", "values.id", "values.name"],
    filters: { product_option_id: (product?.options ?? []).map(({ id }) => id) },
  });
  for (const attribute of attributes as unknown as Attribute[]) {
    const title = product?.options?.find(({ id }) => id === attribute.product_option_id)?.title;
    const remove = (attribute.values ?? [])
      .filter(({ name }) => vacated.some(([axis, value]) => axis === title && value === name))
      .map(({ id }) => id);
    if (remove.length)
      await updateProductAttributesOnProductWorkflow(scope).run({
        input: { product_id: productId, update: [{ id: attribute.id, remove }] },
      });
  }
}
