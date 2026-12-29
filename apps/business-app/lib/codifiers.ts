/**
 * Codificadores (AG-42). Sizes and brands are Mercur global product attributes marked in
 * their metadata (`agestyles_codifier`), so the product form, the filters and the old
 * catalog's size types all read the same lists.
 */
export type AttributeValue = {
  id: string;
  name: string;
  rank?: number | null;
  is_active?: boolean;
  metadata?: Record<string, unknown> | null;
};
export type Attribute = {
  id: string;
  name: string;
  type: string;
  rank?: number | null;
  is_active?: boolean;
  is_variant_axis?: boolean;
  product_id?: string | null;
  metadata?: Record<string, unknown> | null;
  values?: AttributeValue[];
};

export const CODIFIER_KEY = "agestyles_codifier";
export const ATTRIBUTE_FIELDS =
  "id,name,type,rank,is_active,is_variant_axis,is_filterable,product_id,metadata,*values";

/** Size types of the old catalog (Codificadores → Tallas), with their preset sizes. */
export const SIZE_PRESETS: { type: string; name: string; values: string[] }[] = [
  {
    type: "calzado",
    name: "Talla de calzado",
    values: Array.from({ length: 19 }, (_, i) => String(5 + i / 2)),
  },
  { type: "pullovers", name: "Talla de pullover", values: ["XS", "S", "M", "L", "XL", "XXL"] },
  { type: "camiseta", name: "Talla de camiseta", values: ["XS", "S", "M", "L", "XL", "XXL"] },
  { type: "shorts", name: "Talla de shorts", values: ["XS", "S", "M", "L", "XL", "XXL"] },
  {
    type: "pantalon",
    name: "Talla de pantalón",
    values: Array.from({ length: 11 }, (_, i) => String(24 + i)),
  },
];

export const isGlobal = (attribute: Attribute) => !attribute.product_id;
export const isSizeAttribute = (attribute: Attribute) =>
  isGlobal(attribute) && attribute.metadata?.[CODIFIER_KEY] === "size";
export const isBrandAttribute = (attribute: Attribute) =>
  isGlobal(attribute) && attribute.metadata?.[CODIFIER_KEY] === "brand";

export const isColorAttribute = (attribute: Attribute) =>
  isGlobal(attribute) && attribute.metadata?.[CODIFIER_KEY] === "color";
/** The order the administration gave the types of size (AG-254). */
export const byRank = (a: Attribute, b: Attribute) =>
  (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name, "es");

export const activeValues = (attribute: Attribute) =>
  [...(attribute.values ?? [])]
    .filter((value) => value.is_active !== false)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name, "es"));

export const sortedValues = (attribute: Attribute) =>
  [...(attribute.values ?? [])].sort(
    (a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name, "es"),
  );

/** The ids of a list with one of them a place up or down; null when it is already at the end. */
export function movedIds(items: { id: string }[], id: string, delta: 1 | -1) {
  const ids = items.map((item) => item.id);
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return ids;
}

/** URL-safe handle from a Spanish name. */
export function handleFrom(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "item"
  );
}

/** «La usan 3 productos», for what can only be deleted when nobody uses it (AG-243). */
export function usedText(count: number, article: "la" | "lo") {
  if (!count) return `No ${article} usa ningún producto`;
  const start = article === "la" ? "La" : "Lo";
  return count === 1 ? `${start} usa 1 producto` : `${start} usan ${count} productos`;
}

type FamilyPlace = { id: string; name: string; category_id: string; is_active: boolean };
type CategoryPlace = { id: string; name: string; parent_category_id: string | null };

/**
 * What changes when a family stops applying: its category and the subcategories without a family of
 * their own lose its characteristics, or take those of the nearest category above that has one.
 */
export function familyRemovalText(
  family: FamilyPlace,
  families: FamilyPlace[],
  categories: CategoryPlace[],
) {
  if (!family.is_active) return "";
  const others = new Map(
    families
      .filter((item) => item.is_active && item.id !== family.id)
      .map((item) => [item.category_id, item.name]),
  );
  const reached = new Set([family.category_id]);
  for (const parent of reached)
    for (const category of categories)
      if (category.parent_category_id === parent && !others.has(category.id))
        reached.add(category.id);
  const parents = new Map(categories.map((item) => [item.id, item.parent_category_id]));
  let above = parents.get(family.category_id);
  for (let depth = 0; above && !others.has(above) && depth < 8; depth += 1)
    above = parents.get(above);
  const heir = above ? others.get(above) : undefined;
  const name = categories.find((item) => item.id === family.category_id)?.name ?? family.name;
  const inside = reached.size - 1;
  const where = `«${name}»${
    inside ? ` y ${inside === 1 ? "su subcategoría" : `sus ${inside} subcategorías`}` : ""
  }`;
  return heir
    ? `Los productos nuevos de ${where} pedirán las características de «${heir}».`
    : `Los productos nuevos de ${where} dejarán de tener características y filtros propios.`;
}
