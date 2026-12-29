import { havanaDay } from "@agestyles/domain/havana";

/**
 * A store closed for some days (AG-257). Its products stay on show with the notice and nobody can
 * buy them. The day it comes back, in La Habana, it opens by itself; without a date it stays
 * closed until someone opens it. Mercur's own closing dates are not used: they hide the store.
 */
export type StoreClosure = {
  /** First day it serves again, «2027-01-15». */
  back_on: string | null;
  note: string | null;
};

export class StoreClosureError extends Error {}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NOTE = 160;
const MAX_DAYS = 365;

const isDay = (value: unknown): value is string =>
  typeof value === "string" &&
  DAY.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

/** What is stored, only while it is in force. Anything unexpected is an open store. */
export function activeClosure(stored: unknown, now: Date = new Date()): StoreClosure | null {
  if (typeof stored !== "object" || stored === null) return null;
  const { closed, back_on, note } = stored as Record<string, unknown>;
  if (closed !== true) return null;
  const day = isDay(back_on) ? back_on : null;
  if (day && day <= havanaDay(now)) return null;
  return { back_on: day, note: typeof note === "string" && note.trim() ? note.trim() : null };
}

/** What the store sends: null opens it. Throws `StoreClosureError` with a Spanish message. */
export function parseClosure(body: unknown, now: Date = new Date()): StoreClosure | null {
  const { closed, back_on, note } = (body ?? {}) as Record<string, unknown>;
  if (typeof closed !== "boolean") throw new StoreClosureError("Indica si la tienda está cerrada.");
  if (!closed) return null;
  const day = back_on === undefined || back_on === "" ? null : back_on;
  if (day !== null) {
    if (!isDay(day)) throw new StoreClosureError("La fecha de vuelta no es válida.");
    if (day <= havanaDay(now))
      throw new StoreClosureError("La fecha de vuelta tiene que ser de mañana en adelante.");
    if (day > havanaDay(new Date(now.getTime() + MAX_DAYS * 86_400_000)))
      throw new StoreClosureError("La fecha de vuelta no puede pasar de un año.");
  }
  if (note !== undefined && note !== null && typeof note !== "string")
    throw new StoreClosureError("El mensaje debe ser un texto.");
  const text = (note ?? "").trim().replace(/\s+/g, " ");
  if (text.length > MAX_NOTE)
    throw new StoreClosureError(`El mensaje admite como máximo ${MAX_NOTE} caracteres.`);
  return { back_on: day, note: text || null };
}

/** «Vuelve el viernes, 15 de enero», or null without a date. */
export function closureReturn({ back_on }: StoreClosure): string | null {
  if (!back_on) return null;
  const day = new Intl.DateTimeFormat("es-ES", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${back_on}T12:00:00Z`));
  return `Vuelve el ${day}`;
}

/** What a buyer reads when the server refuses the purchase. */
export const closedMessage = (closure: StoreClosure, store?: string | null) =>
  `${store?.trim() || "Esta tienda"} está cerrada por ahora y no admite pedidos.${
    closure.back_on ? ` ${closureReturn(closure)}.` : ""
  }`;
