/**
 * One request for everything a store edits on a product (AG-177). Mercur 2.4.1 allows a single
 * pending change per product and its own routes send details and variants separately, so the
 * second part of an edit was refused. Pure functions: what the body may hold and the change
 * actions it becomes.
 */

type Photo = { id?: string; url: string };
export type VariantUpdate = { id: string; title?: string; sku?: string | null };
export type VariantAddition = { title: string; sku?: string; options?: Record<string, string> };
export type ProductEdit = {
  product: {
    title?: string;
    description?: string | null;
    images?: Photo[];
    thumbnail?: string | null;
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
  variants?: { id: string; title?: string | null; sku?: string | null }[] | null;
};
export type ChangeAction = {
  product_id: string;
  action: "UPDATE" | "VARIANT_ADD" | "VARIANT_UPDATE" | "VARIANT_REMOVE";
  details: Record<string, unknown>;
};

const isEmpty = (value: unknown) => value === undefined || value === null || value === "";
const same = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || a === b;
const urls = (photos: Photo[] | null | undefined) =>
  JSON.stringify([...new Set((photos ?? []).map(({ url }) => url))].sort());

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
  const { images } = edit.product;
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
  for (const { id, ...proposed } of edit.update) {
    const variant = own(id);
    if (removed.has(id)) continue;
    const fields: Record<string, unknown> = {};
    const previous: Record<string, unknown> = {};
    for (const field of ["title", "sku"] as const) {
      if (proposed[field] === undefined || same(proposed[field], variant[field])) continue;
      fields[field] = proposed[field];
      previous[field] = variant[field] ?? null;
    }
    if (Object.keys(fields).length)
      push("VARIANT_UPDATE", { variant_id: id, fields, previous_fields: previous });
  }
  for (const variant of edit.add) push("VARIANT_ADD", { variant });
  return actions;
}
