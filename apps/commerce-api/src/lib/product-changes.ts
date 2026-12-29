/**
 * One request for everything a store edits on a product (AG-177). Mercur 2.4.1 allows a single
 * pending change per product and its own routes send details and variants separately, so the
 * second part of an edit was refused. Pure functions: what the body may hold and the change
 * actions it becomes.
 */

type Photo = { id?: string; url: string };
type Options = Record<string, string>;
export type VariantUpdate = {
  id: string;
  title?: string;
  sku?: string | null;
  /** The size or colour it really is (AG-249); its title is written from them. */
  options?: Options;
};
export type VariantAddition = { title: string; sku?: string; options?: Record<string, string> };
export type ProductEdit = {
  product: {
    title?: string;
    description?: string | null;
    images?: Photo[];
    thumbnail?: string | null;
    /** The new category and what the review shows of it. */
    category?: { id: string; name: string };
    /** What changes with the category or the photos; Medusa merges it. */
    metadata?: Record<string, unknown>;
  };
  update: VariantUpdate[];
  add: VariantAddition[];
  remove: string[];
};
export type CurrentProduct = {
  id: string;
  title?: string | null;
  description?: string | null;
  thumbnail?: string | null;
  images?: Photo[] | null;
  categories?: { id: string; name?: string | null }[] | null;
  variants?:
    | {
        id: string;
        title?: string | null;
        sku?: string | null;
        options?: { value?: string | null; option?: { title?: string | null } | null }[] | null;
      }[]
    | null;
};
export type ChangeAction = {
  product_id: string;
  action: "UPDATE" | "VARIANT_ADD" | "VARIANT_UPDATE" | "VARIANT_REMOVE";
  details: Record<string, unknown>;
};

const isEmpty = (value: unknown) => value === undefined || value === null || value === "";
const same = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || a === b;
const urls = (photos: Photo[] | null | undefined) =>
  JSON.stringify([...new Set((photos ?? []).map(({ url }) => url))]);

/** The sizes and colours of a variant; empty for the single one of a product without them. */
export function variantOptions(
  variant: NonNullable<CurrentProduct["variants"]>[number] | undefined,
): Options {
  return Object.fromEntries(
    (variant?.options ?? []).flatMap(({ value, option }) =>
      option?.title && option.title !== "__default__" && value ? [[option.title, value]] : [],
    ),
  );
}
const optionsKey = (options: Options) =>
  JSON.stringify(Object.entries(options).sort(([a], [b]) => a.localeCompare(b)));

/** «M / Azul» with the new values, in the order its title already had. */
function optionsTitle(title: string | null | undefined, before: Options, after: Options) {
  const parts = (title ?? "").split("/").map((part) => part.trim());
  const place = (axis: string) => {
    const at = parts.indexOf(before[axis]);
    return at < 0 ? parts.length : at;
  };
  return Object.keys(after)
    .sort((a, b) => place(a) - place(b) || a.localeCompare(b, "es"))
    .map((axis) => after[axis])
    .join(" / ");
}

/** Empty when nothing changes; throws a Spanish message for what cannot be sent. */
export function productChangeActions(current: CurrentProduct, edit: ProductEdit): ChangeAction[] {
  const actions: ChangeAction[] = [];
  const push = (action: ChangeAction["action"], details: Record<string, unknown>) =>
    actions.push({ product_id: current.id, action, details });

  for (const field of ["title", "description", "thumbnail"] as const) {
    const value = edit.product[field];
    if (value === undefined || same(value, current[field])) continue;
    push("UPDATE", { field, value, previous_value: current[field] ?? null });
  }
  const { category, images, metadata } = edit.product;
  const categories = current.categories ?? [];
  if (category && !(categories.length === 1 && categories[0].id === category.id)) {
    push("UPDATE", {
      field: "categories",
      value: [{ id: category.id }],
      previous_value: categories.map(({ id }) => ({ id })),
      after: category.name,
      before: categories.map(({ name }) => name).join(", ") || null,
    });
  }
  if (metadata && Object.keys(metadata).length)
    push("UPDATE", { field: "metadata", value: metadata });
  if (images && urls(images) !== urls(current.images)) {
    push("UPDATE", { field: "images", value: images, previous_value: current.images ?? [] });
  }

  const variants = new Map((current.variants ?? []).map((variant) => [variant.id, variant]));
  const own = (id: string) => {
    const variant = variants.get(id);
    if (!variant) throw new Error("Una de las variantes ya no pertenece a este producto.");
    return variant;
  };
  const removed = new Set(edit.remove);
  for (const id of removed) {
    own(id);
    push("VARIANT_REMOVE", { variant_id: id });
  }
  if (removed.size && variants.size - removed.size + edit.add.length < 1)
    throw new Error(
      "No se puede retirar la última variante. Oculta o archiva el producto si ya no lo vendes.",
    );
  const taken = new Set(
    [...variants.values()]
      .filter(({ id }) => !removed.has(id))
      .map((variant) => optionsKey(variantOptions(variant))),
  );
  const claim = (options: Options) => {
    const key = optionsKey(options);
    if (taken.has(key))
      throw new Error(
        `Ya hay una variante «${Object.values(options).join(" / ")}». Suma ahí las unidades y retira la que sobra.`,
      );
    taken.add(key);
  };
  for (const { id, options, ...rest } of edit.update) {
    const variant = own(id);
    if (removed.has(id)) continue;
    const fields: Record<string, unknown> = {};
    const previous: Record<string, unknown> = {};
    const before = variantOptions(variant);
    const axes = Object.keys(before);
    let proposed: { title?: string; sku?: string | null } = rest;
    if (options) {
      if (!axes.length || Object.keys(options).sort().join() !== [...axes].sort().join())
        throw new Error("Elige un valor para cada opción de la variante.");
      if (optionsKey(options) !== optionsKey(before)) {
        claim(options);
        fields.options = options;
        previous.options = before;
      }
      // Also mends a title that no longer says which size it is.
      proposed = { ...rest, title: optionsTitle(variant.title, before, options) };
    } else if (axes.length && rest.title !== undefined && !same(rest.title, variant.title)) {
      throw new Error(
        "El nombre de esta variante sale de su talla o color. Corrígelo con «Cambiar talla/color».",
      );
    }
    for (const field of ["title", "sku"] as const) {
      if (proposed[field] === undefined || same(proposed[field], variant[field])) continue;
      fields[field] = proposed[field];
      previous[field] = variant[field] ?? null;
    }
    if (Object.keys(fields).length)
      push("VARIANT_UPDATE", { variant_id: id, fields, previous_fields: previous });
  }
  for (const variant of edit.add) {
    if (variant.options) claim(variant.options);
    push("VARIANT_ADD", { variant });
  }
  return actions;
}
