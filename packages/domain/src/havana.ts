/**
 * This stage of the marketplace only serves stores and deliveries in La Habana, so an address
 * asks for one of its municipalities instead of a country, a province or a postal code.
 */
export const HAVANA_PROVINCE = "La Habana";
export const HAVANA_COUNTRY_CODE = "cu";

export const HAVANA_MUNICIPALITIES = [
  "Arroyo Naranjo",
  "Boyeros",
  "Centro Habana",
  "Cerro",
  "Cotorro",
  "Diez de Octubre",
  "Guanabacoa",
  "Habana del Este",
  "La Habana Vieja",
  "La Lisa",
  "Marianao",
  "Playa",
  "Plaza de la Revolución",
  "Regla",
  "San Miguel del Padrón",
] as const;

export type HavanaMunicipality = (typeof HAVANA_MUNICIPALITIES)[number];

const plain = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLocaleLowerCase("es");

/** The municipality as listed, ignoring case and accents; `null` if it is not one of them. */
export function findMunicipality(value: string | null | undefined): HavanaMunicipality | null {
  const wanted = plain(value ?? "");
  return HAVANA_MUNICIPALITIES.find((name) => plain(name) === wanted) ?? null;
}

/** Minutes La Habana is ahead of UTC on a given moment (negative: -300, or -240 in summer). */
function havanaOffset(at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Havana",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const local = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((local - at.getTime()) / 60_000);
}

/**
 * A date as typed. A day without time is a whole day in La Habana: until its last second when it
 * is an end, or from its first. `null` if it is not a date.
 */
export function havanaMoment(value: unknown, end = false): Date | null {
  const typed = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(typed)) {
    const date = new Date(typed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const wall = new Date(`${typed}T${end ? "23:59:59" : "00:00:00"}.000Z`);
  return Number.isNaN(wall.getTime())
    ? null
    : new Date(wall.getTime() - havanaOffset(wall) * 60_000);
}

/** The calendar day («2026-12-27») it is in La Habana at a given moment. */
export function havanaDay(at: Date | string = new Date()): string {
  const date = new Date(at);
  return new Date(date.getTime() + havanaOffset(date) * 60_000).toISOString().slice(0, 10);
}
