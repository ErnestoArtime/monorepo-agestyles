import { MedusaError } from "@medusajs/framework/utils";

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};
const DAY = 86_400_000;
export const MAX_PERIOD_DAYS = 366;

/** A day of the calendar («2026-12-29»), or null when none was chosen. */
export function civilDate(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const day = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!day || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day)
    return invalid("La fecha no es válida.");
  return day;
}

const havana = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Havana", dateStyle: "short" });
/** The day it was in Havana. */
export const havanaDay = (at: string | Date) => havana.format(new Date(at));
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;

/** The days to summarise, both included: chosen dates, or the last 7, 30 or 90. */
export function parsePeriod(raw: Record<string, unknown>, now: Date) {
  const from = civilDate(raw.from);
  const to = civilDate(raw.to);
  const today = havanaDay(now);
  if (from || to) {
    const end = to ?? today;
    if (!from) return invalid("Elige desde qué día.");
    if (from > end) return invalid("La fecha de inicio es posterior a la de fin.");
    if (daysBetween(from, end) > MAX_PERIOD_DAYS) return invalid("Elige un año como máximo.");
    return { from, to: end, days: daysBetween(from, end) };
  }
  const asked = Number(raw.days);
  const days = [7, 30, 90].includes(asked) ? asked : 30;
  return { from: addDays(today, 1 - days), to: today, days };
}
