import { MedusaError } from "@medusajs/framework/utils";

/** What a coupon discounts (AG-250): some products, some categories, or everything without both. */
export type CouponScope = { product_ids?: string[]; category_ids?: string[] };
export type ScopedOffer = {
  id: string;
  product_id?: string | null;
  product?: { categories?: ({ id: string; mpath?: string | null } | null)[] | null } | null;
};

const MAX_IDS = 200;

function ids(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > MAX_IDS ||
    value.some((id) => typeof id !== "string" || !/^[\w-]{1,80}$/.test(id))
  )
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los productos del cupón.");
  const list = [...new Set(value as string[])];
  return list.length ? list : undefined;
}

export function parseCouponScope(body: unknown): CouponScope {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const product_ids = ids(raw.product_ids);
  const category_ids = ids(raw.category_ids);
  return { ...(product_ids ? { product_ids } : {}), ...(category_ids ? { category_ids } : {}) };
}

/** A category includes the ones inside it: `mpath` lists every one above. */
export function offersInScope(offers: ScopedOffer[], limits: CouponScope): string[] {
  const { product_ids, category_ids } = limits;
  return offers
    .filter(
      ({ product_id, product }) =>
        (!product_ids && !category_ids) ||
        product_ids?.includes(product_id ?? "") ||
        category_ids?.some((id) =>
          product?.categories?.some(
            (category) => category?.id === id || category?.mpath?.split(".").includes(id),
          ),
        ),
    )
    .map(({ id }) => id);
}

const EDITABLE = [
  "value",
  "min_subtotal",
  "starts_at",
  "ends_at",
  "max_uses",
  "per_buyer",
] as const;

/** The coupon with what was sent; what was not keeps its value. */
export function editedCoupon(record: object, body: Record<string, unknown>) {
  return {
    ...record,
    ...Object.fromEntries(EDITABLE.filter((key) => key in body).map((key) => [key, body[key]])),
  };
}
