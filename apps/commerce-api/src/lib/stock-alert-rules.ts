import { MedusaError } from "@medusajs/framework/utils";

/**
 * When a store hears about its stock (AG-238). Most sell pieces they have one of, so by default
 * only when something runs out; a store that keeps more may ask to be told before.
 */
export const DEFAULT_STOCK_ALERT = 0;
export const MAX_STOCK_ALERT = 20;

export function parseStockAlert(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > MAX_STOCK_ALERT)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Elige un número entre 0 y ${MAX_STOCK_ALERT}.`,
    );
  return Number(value);
}

/** The stored setting; anything unreadable counts as never chosen. */
export const storedStockAlert = (value: unknown): number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_STOCK_ALERT
    ? Number(value)
    : DEFAULT_STOCK_ALERT;

/**
 * What is remembered of an item between two checks and whether to tell the store. It is told once,
 * when the item gets there, not while it stays: an item seen for the first time or a new setting
 * only take note, so neither sends a notice for everything that was already like that.
 */
export function stockAlert(units: number, threshold: number, before: string | null) {
  const state = units <= 0 ? "empty" : units <= threshold ? "low" : "ok";
  const mark = `${threshold}:${state}`;
  const [oldThreshold, oldState] = before?.split(":") ?? [];
  const tell =
    before !== null &&
    (state === "empty"
      ? oldState !== "empty"
      : state === "low" && oldState === "ok" && Number(oldThreshold) === threshold);
  return { mark, tell };
}
