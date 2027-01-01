/**
 * Public links to a product or a store (AG-256), the only place that builds them. At Tienda's own
 * address since AG-304: its web server hands these two paths to `apps/catalog-links`, which answers
 * with the photo, name and price WhatsApp and Facebook show in the chat and takes the person to the
 * page at once. The ones already shared with the old address keep working.
 */
export const SHARE_ORIGIN = "https://tienda.eav-labs.com";

const usable = (value: string | null | undefined): value is string =>
  !!value && /^[A-Za-z0-9][A-Za-z0-9_-]{0,200}$/.test(value);

/** By its name when it has one; the service also understands the id. */
export function productLink(product: { id: string; handle?: string | null }): string {
  return `${SHARE_ORIGIN}/productos/${encodeURIComponent(usable(product.handle) ? product.handle : product.id)}`;
}

/** Null without a usable handle: the service does not look stores up by id. */
export function storeLink(handle: string | null | undefined): string | null {
  return handle && /^[a-z0-9][a-z0-9-]{0,80}$/.test(handle)
    ? `${SHARE_ORIGIN}/tiendas/${handle}`
    : null;
}
