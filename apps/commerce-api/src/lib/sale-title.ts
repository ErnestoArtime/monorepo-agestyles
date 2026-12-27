/**
 * «Guayabera · M»: the product with its variant. Medusa names an inventory item after the variant
 * only («M», or «Default» when there is one), which says nothing on its own.
 */
export function saleTitle(product: string, variant?: string | null): string {
  const name = variant?.trim();
  return name && !/^(default( (variant|title))?|única)$/i.test(name) && name !== product
    ? `${product} · ${name}`
    : product;
}
