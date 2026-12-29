import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  createProductAttributesWorkflow,
  createProductAttributeValuesWorkflow,
} from "@mercurjs/core/workflows";
import {
  COLOR_NAME,
  colorKey,
  DEFAULT_COLORS,
  offeredColors,
  pickColorList,
  type ColorList,
} from "./color-rules";

export async function readColorList(scope: MedusaContainer): Promise<ColorList | null> {
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_attribute",
    fields: [
      "id",
      "name",
      "type",
      "product_id",
      "is_active",
      "is_variant_axis",
      "metadata",
      "values.id",
      "values.name",
      "values.rank",
      "values.is_active",
    ],
    filters: { product_id: null, is_variant_axis: true },
  });
  return pickColorList(data as unknown as ColorList[]);
}

/**
 * The attribute with the values of the chosen colours. The list is created the first time a store
 * uses it, and a usual colour missing from it is added then; a repeated request finds both.
 */
export async function prepareColors(scope: MedusaContainer, names: string[]) {
  const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);
  return scope.resolve(Modules.LOCKING).execute(
    "agestyles-color-list",
    async () => {
      let list = await readColorList(scope);
      const offered = new Map(offeredColors(list).map((name) => [colorKey(name), name]));
      const unknown = names.find((name) => !offered.has(colorKey(name)));
      if (unknown) throw invalid(`«${unknown}» no está en la lista de colores.`);
      if (!list) {
        await createProductAttributesWorkflow(scope).run({
          input: {
            attributes: [
              {
                name: COLOR_NAME,
                handle: "agestyles-color",
                type: "multi_select",
                is_variant_axis: true,
                is_filterable: true,
                metadata: { agestyles_codifier: "color" },
                values: DEFAULT_COLORS.map((name, rank) => ({ name, rank })),
              },
            ],
          } as never,
        });
      } else {
        const known = new Set((list.values ?? []).map(({ name }) => colorKey(name)));
        const missing = [...new Set(names.map(colorKey))].filter((key) => !known.has(key));
        if (missing.length)
          await createProductAttributeValuesWorkflow(scope).run({
            input: {
              attribute_id: list.id,
              values: missing.map((key, index) => ({
                name: offered.get(key)!,
                rank: known.size + index,
                is_active: true,
              })),
            },
          });
      }
      list = await readColorList(scope);
      const values = names.map((name) =>
        list?.values?.find((value) => colorKey(value.name) === colorKey(name)),
      );
      if (!list || values.some((value) => !value))
        throw invalid("No se pudo preparar la lista de colores. Inténtalo de nuevo.");
      return {
        id: list.id,
        name: list.name,
        value_ids: [...new Set(values.map((value) => value!.id))],
        names: values.map((value) => value!.name),
      };
    },
    { timeout: 15 },
  );
}
