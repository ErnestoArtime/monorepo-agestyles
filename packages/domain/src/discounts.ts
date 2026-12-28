/**
 * AG-225: price reductions of a store's offers. A sale has dates and ends by itself; a quantity
 * tier lowers the unit price from N units on. Medusa charges both on its own (a `sale` price list
 * and `min_quantity` prices); these pure rules validate what a store types and tell the apps
 * which of the two applies, so the screen explains exactly what the cart charges.
 */

import { havanaDay, havanaMoment } from "@agestyles/domain/havana";

export class DiscountError extends Error {}

export const MAX_SALE_DAYS = 90;
export const MAX_TIERS = 3;
export const MAX_DISCOUNT_PERCENT = 90;

/** «Desde N unidades, X USD cada una». */
export type QuantityTier = { min_quantity: number; amount: number };
export type OfferSale = {
  amount: number;
  /** Normal price the offer had when the sale was created; the store never types it. */
  before: number;
  starts_at: string | null;
  ends_at: string;
  /** The store chose not to tell buyers when it ends (AG-230); it ends all the same. */
  hide_end?: true;
};
export type OfferDiscount = {
  offer_id: string;
  /** Normal price of one unit. */
  price: number;
  sale: OfferSale | null;
  tiers: QuantityTier[];
};

export type EffectivePrice = {
  amount: number;
  /** Price to show crossed out; null when nothing lowers the normal one. */
  before: number | null;
  reason: "sale" | "quantity" | null;
  /** The end to show; null too when the store keeps it to itself. */
  ends_at: string | null;
};

export const saleIsLive = (
  sale: Pick<OfferSale, "starts_at" | "ends_at">,
  now: Date = new Date(),
) =>
  (!sale.starts_at || new Date(sale.starts_at).getTime() <= now.getTime()) &&
  new Date(sale.ends_at).getTime() >= now.getTime();

/** What one unit costs when buying `quantity`: the best of sale and tier, never both. */
export function effectivePrice(
  { price, sale, tiers }: Omit<OfferDiscount, "offer_id">,
  quantity = 1,
  now: Date = new Date(),
): EffectivePrice {
  const tier = tiers
    .filter((row) => row.min_quantity <= quantity && row.amount < price)
    .sort((a, b) => a.amount - b.amount)[0];
  if (sale && sale.amount < price && saleIsLive(sale, now) && !(tier && tier.amount < sale.amount))
    return {
      amount: sale.amount,
      // Raising the normal price during the sale does not make it look bigger.
      before: Math.min(price, sale.before),
      reason: "sale",
      ends_at: sale.hide_end ? null : sale.ends_at,
    };
  if (tier) return { amount: tier.amount, before: price, reason: "quantity", ends_at: null };
  return { amount: price, before: null, reason: null, ends_at: null };
}

/**
 * The same for the apps: the server only sends sales that are running, so the clock of the phone,
 * often wrong, does not decide.
 */
export const offeredPrice = (discount: Omit<OfferDiscount, "offer_id">, quantity = 1) =>
  effectivePrice(discount, quantity, new Date(discount.sale?.ends_at ?? 0));

/** Whole percentage off, rounded down so it never promises more than it gives. */
export const percentOff = (before: number, amount: number) =>
  before > 0 ? Math.max(0, Math.floor((1 - amount / before) * 100 + 1e-6)) : 0;

/** «5 ene», in La Habana. */
export const shortDay = (at: string | Date) =>
  new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    timeZone: "America/Havana",
  })
    .format(new Date(at))
    .replace(/\.$/, "");

/** «-20 % · Hasta el 5 ene», or only «-20 %» when the store does not show the end. */
export const saleNote = (before: number, amount: number, endsAt: string | null) =>
  [
    percentOff(before, amount) ? `-${percentOff(before, amount)} %` : null,
    endsAt ? `Hasta el ${shortDay(endsAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ") || "Rebajado";

const fail = (message: string): never => {
  throw new DiscountError(message);
};
const cents = (value: number) => Math.round(value * 100) / 100;
const plain = (value: number) => String(value).replace(".", ",");

/** A reduced price typed as an amount or as a percentage; always below the normal price. */
export function parseReducedPrice(
  raw: { amount?: unknown; percent?: unknown },
  price: number,
): number {
  if ((raw.amount === undefined) === (raw.percent === undefined))
    fail("Escribe el precio rebajado o el porcentaje.");
  if (raw.percent !== undefined) {
    const percent = Number(raw.percent);
    if (!Number.isInteger(percent) || percent < 1 || percent > MAX_DISCOUNT_PERCENT)
      fail(`El porcentaje debe ser un número entero entre 1 y ${MAX_DISCOUNT_PERCENT}.`);
    const amount = cents(price * (1 - percent / 100));
    if (amount < 0.01 || amount >= price)
      fail(`Un ${percent} % no baja el precio de ${plain(price)} USD. Escribe otro porcentaje.`);
    return amount;
  }
  const amount = Number(raw.amount);
  if (!(amount >= 0.01) || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6)
    fail("El precio rebajado debe ser de 0,01 USD o más, con dos decimales como máximo.");
  if (amount >= price)
    fail(`El precio rebajado debe ser menor que el normal (${plain(price)} USD).`);
  return cents(amount);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function day(value: unknown, end: boolean): Date | null {
  if (typeof value !== "string" || !DAY.test(value.trim())) return null;
  const moment = havanaMoment(value, end);
  // «2026-02-31» would silently become another day.
  return moment && havanaDay(moment) === value.trim() ? moment : null;
}

/** First and last day of a sale, whole days in La Habana. The last one is mandatory. */
export function parseSalePeriod(
  raw: { starts_on?: unknown; ends_on?: unknown },
  now: Date = new Date(),
): { starts_at: string | null; ends_at: string } {
  const today = havanaDay(now);
  const typedStart = raw.starts_on ? day(raw.starts_on, false) : null;
  if (raw.starts_on && !typedStart) fail("La fecha de inicio no es válida.");
  if (!raw.ends_on) fail("Escribe hasta qué día dura la rebaja.");
  const end = day(raw.ends_on, true) ?? fail("La fecha de fin no es válida.");
  const startDay = typedStart ? havanaDay(typedStart) : today;
  if (startDay < today) fail("La rebaja no puede empezar en un día que ya pasó.");
  const endDay = havanaDay(end);
  if (endDay < startDay) fail("La rebaja no puede terminar antes de empezar.");
  const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days(startDay, endDay) > MAX_SALE_DAYS)
    fail(`Una rebaja dura como máximo ${MAX_SALE_DAYS} días.`);
  if (days(today, startDay) > MAX_SALE_DAYS)
    fail(`La rebaja debe empezar en los próximos ${MAX_SALE_DAYS} días.`);
  return {
    starts_at: typedStart && startDay > today ? typedStart.toISOString() : null,
    ends_at: end.toISOString(),
  };
}

/** Up to three tiers, each one cheaper than the one before; an empty list removes them. */
export function parseTiers(raw: unknown, price: number): QuantityTier[] {
  if (!Array.isArray(raw)) return fail("Revisa las cantidades.");
  if (raw.length > MAX_TIERS) fail(`Puedes poner hasta ${MAX_TIERS} cantidades.`);
  const tiers = (raw as { min_quantity?: unknown; amount?: unknown; percent?: unknown }[])
    .map((row) => {
      const units = Number(row?.min_quantity);
      if (!Number.isInteger(units) || units < 2 || units > 10_000)
        fail("La cantidad debe ser un número entero entre 2 y 10.000.");
      return { min_quantity: units, amount: parseReducedPrice(row, price) };
    })
    .sort((a, b) => a.min_quantity - b.min_quantity);
  tiers.forEach((tier, index) => {
    const previous = tiers[index - 1];
    if (!previous) return;
    if (previous.min_quantity === tier.min_quantity)
      fail(`La cantidad ${tier.min_quantity} aparece dos veces.`);
    if (tier.amount >= previous.amount) fail("Cuantas más unidades, más barata debe ser cada una.");
  });
  return tiers;
}
