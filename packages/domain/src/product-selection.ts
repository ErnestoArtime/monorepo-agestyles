/**
 * AG-227: sharing products from Negocio, as photos with the price on them or as a link to the
 * Tienda that shows only the chosen ones. Pure rules shared by the API and the apps.
 */
import { cupToCharge } from "@agestyles/domain/currency";

export const MAX_SELECTION = 30;
export const MAX_PRICE_PHOTOS = MAX_SELECTION;

/** Valid product ids of a link, in order and without repeats; anything else is ignored. */
export function parseSelectionIds(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const ids = value.split(",").filter((id) => /^prod_[A-Za-z0-9]+$/.test(id));
  return [...new Set(ids)].slice(0, MAX_SELECTION);
}

export function selectionUrl(
  siteUrl: string,
  store: { id: string; name: string },
  productIds: string[],
  option?: { key: "talla" | "color"; label: string },
): string {
  // Commas are left as they are: the link is read by people and every «%2C» makes it longer.
  const ids = parseSelectionIds(productIds.join(",")).join(",");
  return `${siteUrl.replace(/\/+$/, "")}/?filtro=seleccion&tienda=${encodeURIComponent(store.id)}&nombre=${encodeURIComponent(store.name)}&ids=${ids}${option ? "&" + option.key + "=" + encodeURIComponent(option.label) : ""}`;
}

const LISTED = 10;

/** The message that goes with the link, ready for WhatsApp. */
export function buildSelectionMessage(input: {
  store: string;
  products: { title: string; price?: string | null }[];
  link: string;
}): string {
  const lines = input.products
    .slice(0, LISTED)
    .map(({ title, price }) => `• ${title.trim()}${price ? ` · ${price}` : ""}`);
  const more = input.products.length - lines.length;
  if (more > 0) lines.push(`…y ${more} más`);
  return `*${input.store.trim()}*\n${lines.join("\n")}\n\nMíralos y pídelos aquí: ${input.link}`;
}

export type PhotoCurrency = "usd" | "cup" | "both";
export type PhotoSettings = {
  currency: PhotoCurrency;
  position: "top" | "bottom";
  name: boolean;
};
export const DEFAULT_PHOTO_SETTINGS: PhotoSettings = {
  currency: "both",
  position: "bottom",
  name: true,
};

/** Reads settings from a query or from what the phone remembers; anything odd is the default. */
export function readPhotoSettings(raw: unknown): PhotoSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    currency:
      value.currency === "usd" || value.currency === "cup"
        ? value.currency
        : DEFAULT_PHOTO_SETTINGS.currency,
    position: value.position === "top" ? "top" : "bottom",
    name: value.name !== false && value.name !== "false",
  };
}

const usdText = (amount: number) =>
  `${new Intl.NumberFormat("es-ES", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(amount)} USD`;
const cupText = (amount: number) =>
  `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: true }).format(amount)} CUP`;

/**
 * The price lines of a photo: the lowest of the store's offers, «Desde» when they differ. CUP uses
 * the store's fixed price of the offer or its rate; without either, the price stays in USD.
 */
export function photoPrices(
  offers: { id: string; usd: number }[],
  rates: { rate: number | null; rounding: number; cup_prices?: Record<string, number> },
  currency: PhotoCurrency,
): string[] {
  if (!offers.length) return [];
  const line = (amounts: number[], text: (amount: number) => string) => {
    const lowest = Math.min(...amounts);
    return `${amounts.some((amount) => amount !== lowest) ? "Desde " : ""}${text(lowest)}`;
  };
  const usd = line(
    offers.map((offer) => offer.usd),
    usdText,
  );
  const pesos = offers.map(
    (offer) =>
      rates.cup_prices?.[offer.id] ??
      (rates.rate ? cupToCharge(offer.usd, rates.rate, rates.rounding) : null),
  );
  if (currency === "usd" || pesos.some((amount) => amount === null)) return [usd];
  const cup = line(pesos as number[], cupText);
  return currency === "cup" ? [cup] : [usd, cup];
}
