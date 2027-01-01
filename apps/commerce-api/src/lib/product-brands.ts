import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";

export type BrandValue = { id: string; name: string; is_active?: boolean; rank?: number | null };
type BrandList = {
  id: string;
  metadata?: Record<string, unknown>;
  values: BrandValue[];
  is_active: boolean;
  name: string;
  product_id?: string | null;
  is_variant_axis: boolean;
};
export const brandKey = (s: string) => s.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();

export async function brandList(scope: MedusaContainer) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product_attribute",
    fields: [
      "id",
      "product_id",
      "name",
      "metadata",
      "is_variant_axis",
      "is_active",
      "values.id",
      "values.name",
      "values.rank",
      "values.is_active",
    ],
    filters: { product_id: null, is_variant_axis: false },
  });
  const lists = (data as unknown as BrandList[]).filter((a) => !a.product_id && !a.is_variant_axis);
  const list =
    lists.find((a) => a.metadata?.agestyles_codifier === "brand") ??
    lists.find((a) => brandKey(a.name) === "marca");
  return list?.is_active ? list : null;
}

export async function productBrand(scope: Pick<MedusaContainer, "resolve">, id: string) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "product_attribute_values.id",
      "product_attribute_values.name",
      "product_attribute_values.attribute.name",
      "product_attribute_values.attribute.metadata",
    ],
    filters: { id },
  });
  const product = data[0] as unknown as {
    product_attribute_values?: (BrandValue & { attribute?: BrandList })[];
  };
  const value = product?.product_attribute_values?.find(
    (v) =>
      v.attribute?.metadata?.agestyles_codifier === "brand" ||
      brandKey(v.attribute?.name ?? "") === "marca",
  );
  return value ? { id: value.id, name: value.name } : null;
}

export async function brandUpdate(scope: MedusaContainer, id: string | null) {
  const list = await brandList(scope);
  if (!list || (id !== null && !list.values.some((v) => v.id === id && v.is_active !== false)))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige una marca activa de la lista.");
  return { id: list.id, value_ids: id ? [id] : [] };
}
