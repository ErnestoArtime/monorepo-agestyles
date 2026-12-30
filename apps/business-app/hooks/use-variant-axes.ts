import { useState } from "react";
import { explainError } from "@agestyles/api-client/error-cause";
import { useBusiness } from "../context/business-context";
import {
  activeValues,
  ATTRIBUTE_FIELDS,
  byRank,
  isGlobal,
  isSizeAttribute,
  type Attribute,
} from "../lib/codifiers";
import type { SellerVariant } from "../lib/product-edit";
import {
  canGetSizes,
  deriveVariantAxes,
  sizeChoices,
  withListedValues,
  type VariantAxis,
} from "../lib/variant-options";

/** The sizes and colours a product can have, asked when somebody adds or corrects a variant. */
export function useVariantAxes(productId: string) {
  const { request } = useBusiness();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<SellerVariant[]>([]);
  const [baseAxes, setAxes] = useState<VariantAxis[]>([]);
  const [lists, setLists] = useState<ReturnType<typeof sizeChoices>>([]);
  const [listId, setListId] = useState("");
  /** Created without sizes: they come whole from the list somebody chooses (AG-272). */
  const [unsized, setUnsized] = useState(false);
  const list = lists.find((l) => l.id === listId);
  const axes = unsized
    ? list
      ? [{ title: list.name, values: list.values }]
      : []
    : list
      ? baseAxes.map((a) => (a.title === "Talla" ? { ...a, values: list.values } : a))
      : baseAxes;

  /** `previous` is the list already chosen for another variant: they all share it. */
  async function load(previous?: string) {
    setLoading(true);
    setError("");
    try {
      const [{ variants = [] }, { product_attributes: attributes = [] }] = await Promise.all([
        request<{ variants?: SellerVariant[] }>(
          `/vendor/products/${productId}/variants?limit=100&fields=id,title,sku,options.value,options.option.title`,
        ),
        // Every size of the list, not only the ones already on sale (AG-203).
        request<{ product_attributes?: Attribute[] }>(
          `/vendor/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
        ),
      ]);
      const found = withListedValues(
        deriveVariantAxes(variants),
        attributes
          .filter((entry) => entry.is_variant_axis && entry.is_active !== false && isGlobal(entry))
          .map((entry) => ({
            title: entry.name,
            values: activeValues(entry).map(({ name }) => name),
          })),
      );
      const size = found.find((a) => a.title === "Talla");
      const bare = canGetSizes(variants);
      const choices =
        size || bare
          ? sizeChoices(
              size?.values ?? [],
              attributes
                .filter((l) => isSizeAttribute(l) && l.is_variant_axis && l.is_active !== false)
                .sort(byRank)
                .map((l) => ({
                  id: l.id,
                  name: l.name,
                  values: activeValues(l).map((v) => v.name),
                })),
            )
          : [];
      setUnsized(bare);
      setLists(previous ? choices.filter((l) => l.id === previous) : choices);
      setListId(previous ?? (choices.length === 1 ? choices[0].id : ""));
      setExisting(variants);
      setAxes(found);
      return { variants, axes: found, sizes: bare && choices.length > 0 };
    } catch (cause) {
      setError(explainError(cause, "No se pudieron consultar las opciones del producto."));
      return null;
    } finally {
      setLoading(false);
    }
  }

  return {
    loading,
    error,
    setError,
    existing,
    axes,
    unsized,
    lists,
    listId,
    setListId,
    /** The product takes its sizes from one of several lists and it is not known which. */
    needsList: lists.length > 0 && !list,
    load,
  };
}
