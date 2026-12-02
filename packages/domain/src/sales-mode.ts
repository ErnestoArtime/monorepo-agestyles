/**
 * AG-80: how a store takes orders. `marketplace` is the normal checkout (cart, delivery, manual
 * payment). `catalog_whatsapp` shows the store's products but sends the buyer to the store's
 * WhatsApp to agree the order, for stores that do not want payment or delivery on the platform.
 * Pure rules shared by the API (validation and the cart gate) and the apps (button, link, QR).
 */
import { normalizeWhatsAppPhone } from "@agestyles/domain/whatsapp";

export const SALES_MODES = ["marketplace", "catalog_whatsapp"] as const;
export type SalesMode = (typeof SALES_MODES)[number];

export const SALES_MODE_LABEL: Record<SalesMode, string> = {
  marketplace: "Venta en la plataforma",
  catalog_whatsapp: "Solo catálogo y pedidos por WhatsApp",
};

export const SALES_MODE_HINT: Record<SalesMode, string> = {
  marketplace: "Los compradores añaden al carrito, eligen entrega y pagan con comprobante.",
  catalog_whatsapp:
    "Tus productos se ven en la plataforma, pero el comprador te escribe por WhatsApp para pedir. No hay carrito, entrega ni comprobante.",
};

export const CATALOG_ONLY_CART_MESSAGE =
  "Esta tienda recibe los pedidos por WhatsApp. Escríbele desde su ficha.";

export class SalesModeError extends Error {}

/** What a store has stored; anything unknown is the normal marketplace mode. */
export function readSalesMode(stored: unknown): SalesMode {
  const mode = (stored as { mode?: unknown } | null | undefined)?.mode;
  return SALES_MODES.find((value) => value === mode) ?? "marketplace";
}

/** Validates what a store sends. WhatsApp mode needs a number to send the buyers to. */
export function parseSalesModeInput(body: unknown, whatsapp: string | null | undefined): SalesMode {
  const mode = (body as { mode?: unknown } | null | undefined)?.mode;
  const found = SALES_MODES.find((value) => value === mode);
  if (!found) throw new SalesModeError("Elige cómo quieres recibir los pedidos.");
  if (found === "catalog_whatsapp" && !normalizeWhatsAppPhone(whatsapp)) {
    throw new SalesModeError(
      "Para recibir pedidos por WhatsApp, añade primero tu número en Información de la tienda.",
    );
  }
  return found;
}

/** The public page of a store in the catalog site, or null without a usable handle. */
export function storeShareUrl(siteUrl: string, handle: string | null | undefined): string | null {
  if (!handle || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(handle)) return null;
  return `${siteUrl.replace(/\/+$/, "")}/tiendas/${handle}`;
}

export type CatalogOrder = {
  phone: string | null | undefined;
  storeName: string;
  productTitle: string;
  variant?: string | null;
  quantity: number;
  unitPrice?: number | null;
  currencyCode?: string | null;
  /** Link to the product, so the store knows exactly which one it is. */
  productUrl?: string | null;
};

function money(amount: number, currencyCode: string) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: currencyCode.toUpperCase(),
  }).format(amount);
}

export function buildCatalogOrderMessage(order: CatalogOrder): string {
  let message = `¡Hola, ${order.storeName}! Quiero pedir este producto que vi en AgeStyles:\n\n`;
  message += `${order.productTitle}\n`;
  if (order.variant && order.variant !== "Default") message += `Variante: ${order.variant}\n`;
  message += `Cantidad: ${order.quantity}\n`;
  if (order.unitPrice != null && order.unitPrice > 0 && order.currencyCode) {
    message += `Precio: ${money(order.unitPrice, order.currencyCode)}\n`;
  }
  if (order.productUrl) message += `\n${order.productUrl}\n`;
  message += "\n¿Me confirmas disponibilidad, entrega y forma de pago?";
  return message;
}

/** wa.me link for the store's number, or null when the store has no valid number. */
export function buildCatalogOrderUrl(order: CatalogOrder): string | null {
  const phone = normalizeWhatsAppPhone(order.phone);
  if (!phone || order.quantity < 1) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(buildCatalogOrderMessage(order))}`;
}
