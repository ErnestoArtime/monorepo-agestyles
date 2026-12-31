import type { SpecificationsView } from "../components/product-specifications";
import type { Brand } from "../components/brand-picker";

export type CatalogAction = "brand" | "attributes" | "copy" | "sizes";
export type Snapshot = {
  direct_edit?: boolean;
  archived?: boolean;
  pending?: boolean;
  brand?: Brand | null;
  variants: { options: Record<string, string> }[];
  specifications?: SpecificationsView;
};
export type SizeList = { id: string; name: string; values: string[] };
export type Choice = {
  action: CatalogAction;
  replace: boolean;
  brand?: Brand | null;
  list?: SizeList;
  family?: string;
  source?: string;
  values: Record<string, string>;
};
export type Patch = { body: object; summary: string };

export function missingSizes(item: Snapshot, list: SizeList) {
  const existing = new Set<string>();
  for (const { options } of item.variants) {
    const [axis] = Object.keys(options);
    if (
      Object.keys(options).length !== 1 ||
      (axis !== "Talla" && axis !== list.name) ||
      !list.values.includes(options[axis])
    )
      return null;
    existing.add(options[axis]);
  }
  if (!existing.size) return null;
  return {
    axis: Object.keys(item.variants[0].options)[0],
    missing: [...new Set(list.values)].filter((size) => !existing.has(size)),
  };
}

export function catalogPatch(id: string, item: Snapshot, choice: Choice): Patch | string {
  if (item.archived) return "Archivado";
  if (item.pending) return "En revisión";
  if (choice.action === "brand") {
    if (!item.direct_edit) return "Sin edición directa";
    if (!choice.brand || item.brand?.id === choice.brand.id) return "Sin cambios";
    if (item.brand && !choice.replace) return "Ya tiene marca";
    return {
      body: { brand_value_id: choice.brand.id },
      summary: [item.brand?.name, choice.brand.name].filter(Boolean).join(" → "),
    };
  }
  if (choice.action === "sizes") {
    if (!choice.list) return "Elige la lista";
    const sizes = missingSizes(item, choice.list);
    if (!sizes) return "Revisa las tallas en la ficha";
    if (!sizes.missing.length) return "Tallas completas";
    if (sizes.missing.length > 50) return "Más de 50 tallas nuevas";
    return {
      body: {
        variants: {
          size_list_id: choice.list.id,
          add: sizes.missing.map((title) => ({ title, options: { [sizes.axis]: title } })),
        },
      },
      summary: sizes.missing.join(" · "),
    };
  }
  if (id === choice.source) return "Ficha de origen";
  const data = item.specifications;
  if (!data) return "No se pudieron leer las características";
  if (!data.family || data.family.id !== choice.family) return "Otra familia o sin familia";
  if (!data.can_edit) return "Sin permiso de edición";
  const specifications = { ...data.specifications };
  const summary: string[] = [];
  for (const { key } of data.fields) {
    const value = choice.values[key]?.trim();
    const before = specifications[key]?.trim();
    if (!value || before === value || (before && !choice.replace)) continue;
    specifications[key] = value;
    summary.push(key + " · " + (before ? before + " → " : "") + value);
  }
  return summary.length ? { body: { specifications }, summary: summary.join(", ") } : "Sin cambios";
}
