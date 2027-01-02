/**
 * Delivery prices in La Habana (AG-77). The administration chooses how home delivery is priced
 * for the whole marketplace — each shipping option's own fixed price, a table by municipality,
 * or by distance between the store and the address — and may let each store set its own
 * amounts. Pure rules shared by the API and the apps, so both quote the same figure.
 */
import { findMunicipality } from "@agestyles/domain/havana";

export const DELIVERY_MODES = ["fixed", "municipality", "distance"] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

/** Price per municipality; a municipality without a price is not delivered to. */
export type MunicipalityFees = Record<string, number>;

export type DistanceFees = {
  /** Absent on existing tariffs, which keep charging straight-line kilometres. */
  by_route?: boolean;
  base: number;
  per_km: number;
  /** Farthest delivery in kilometres; `null` means no limit. */
  max_km: number | null;
};

export type DeliveryTariff = {
  /** Currency the amounts were typed in (AG-78); missing means USD. CUP is converted at quote time. */
  currency?: "usd" | "cup";
  municipality_fees: MunicipalityFees;
  distance: DistanceFees;
};

export type DeliverySettings = DeliveryTariff & {
  mode: DeliveryMode;
  /** Whether stores may replace the marketplace amounts with their own. */
  allow_store_prices: boolean;
};

export type StoreDelivery = DeliveryTariff & { use_own: boolean };

export type GeoPoint = { lat: number; lng: number };

export const DEFAULT_DELIVERY_SETTINGS: DeliverySettings = {
  mode: "fixed",
  allow_store_prices: false,
  municipality_fees: {},
  distance: { base: 0, per_km: 0, max_km: null },
};

export class DeliveryValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeliveryValidationError";
  }
}

const MAX_AMOUNT = 10_000;
const MAX_AMOUNT_CUP = 1_000_000;
const MAX_KM = 200;

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function amount(value: unknown, label: string, max = MAX_AMOUNT): number {
  const number = typeof value === "string" ? Number(value.trim().replace(",", ".")) : value;
  if (typeof number !== "number" || !Number.isFinite(number) || number < 0 || number > max) {
    throw new DeliveryValidationError(`${label}: escribe un número entre 0 y ${max}.`);
  }
  return Math.round(number * 100) / 100;
}

function parseTariff(body: Record<string, unknown>): DeliveryTariff {
  const currency = body.currency === "cup" ? "cup" : "usd";
  const max = currency === "cup" ? MAX_AMOUNT_CUP : MAX_AMOUNT;
  const fees: MunicipalityFees = {};
  for (const [name, value] of Object.entries(record(body.municipality_fees))) {
    const municipality = findMunicipality(name);
    if (!municipality) throw new DeliveryValidationError(`Municipio no válido: ${name}.`);
    if (value === null || (typeof value === "string" && !value.trim())) continue;
    fees[municipality] = amount(value, municipality, max);
  }
  const distance = record(body.distance);
  const maxKm = distance.max_km;
  return {
    currency,
    municipality_fees: fees,
    distance: {
      ...(distance.by_route === true ? { by_route: true } : {}),
      base: amount(distance.base ?? 0, "Precio base", max),
      per_km: amount(distance.per_km ?? 0, "Precio por kilómetro", max),
      max_km:
        maxKm === null || maxKm === undefined || maxKm === ""
          ? null
          : amount(maxKm, "Distancia máxima", MAX_KM),
    },
  };
}

/** Whether a tariff has amounts for a way of pricing. */
export const pricesMode = (mode: DeliveryMode, tariff: DeliveryTariff) =>
  mode === "municipality"
    ? Object.keys(tariff.municipality_fees).length > 0
    : mode !== "distance" || Boolean(tariff.distance.base || tariff.distance.per_km);

/** A mode must come with the amounts it needs, or buyers could not get any delivery. */
function requireUsable(mode: DeliveryMode, tariff: DeliveryTariff) {
  if (mode === "municipality" && !Object.keys(tariff.municipality_fees).length) {
    throw new DeliveryValidationError("Pon el precio de al menos un municipio.");
  }
  if (mode === "distance" && !tariff.distance.base && !tariff.distance.per_km) {
    throw new DeliveryValidationError("Pon un precio base o un precio por kilómetro.");
  }
}

export function parseDeliverySettings(body: unknown): DeliverySettings {
  const raw = record(body);
  if (!DELIVERY_MODES.includes(raw.mode as DeliveryMode)) {
    throw new DeliveryValidationError("Elige cómo se calcula la entrega.");
  }
  const settings: DeliverySettings = {
    mode: raw.mode as DeliveryMode,
    allow_store_prices: raw.allow_store_prices === true,
    ...parseTariff(raw),
  };
  requireUsable(settings.mode, settings);
  return settings;
}

export function parseStoreDelivery(body: unknown, mode: DeliveryMode): StoreDelivery {
  const raw = record(body);
  const store: StoreDelivery = { use_own: raw.use_own === true, ...parseTariff(raw) };
  if (store.use_own) requireUsable(mode, store);
  return store;
}

/**
 * The amounts that apply to a store: its own when allowed and chosen, else the marketplace's. Its
 * own only count if they price the current mode: after the marketplace changed it, a store without
 * amounts for the new one was delivering for free (AG-202).
 */
export function effectiveTariff(
  settings: DeliverySettings,
  store?: StoreDelivery | null,
): DeliveryTariff {
  return settings.allow_store_prices && store?.use_own && pricesMode(settings.mode, store)
    ? store
    : settings;
}

/**
 * The same tariff in USD, which is what Medusa prices shipping in. A tariff typed in CUP is
 * divided by the rate in force when the option is quoted, so it follows the rate by itself.
 */
export function tariffToUsd(
  tariff: DeliveryTariff,
  cupPerUsd: number | null,
): DeliveryTariff | null {
  if (tariff.currency !== "cup") return tariff;
  if (!(cupPerUsd && Number.isFinite(cupPerUsd) && cupPerUsd > 0)) return null;
  const usd = (value: number) => Math.round((value / cupPerUsd) * 100) / 100;
  return {
    currency: "usd",
    municipality_fees: Object.fromEntries(
      Object.entries(tariff.municipality_fees).map(([name, fee]) => [name, usd(fee)]),
    ),
    distance: {
      ...(tariff.distance.by_route ? { by_route: true } : {}),
      base: usd(tariff.distance.base),
      per_km: usd(tariff.distance.per_km),
      max_km: tariff.distance.max_km,
    },
  };
}

export function validPoint(value: unknown): GeoPoint | null {
  const raw = record(value);
  const coordinate = (value: unknown) =>
    typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  const lat = coordinate(raw.lat);
  const lng = coordinate(raw.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { lat, lng }
    : null;
}

/** Straight-line distance in kilometres (haversine). */
export function distanceKm(from: GeoPoint, to: GeoPoint): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(to.lat - from.lat);
  const dLng = radians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type DeliveryUnavailable =
  | "no_municipality"
  | "municipality_not_covered"
  | "no_location"
  | "store_without_location"
  | "route_unavailable"
  | "too_far"
  | "no_price";

export const DELIVERY_UNAVAILABLE_LABEL: Record<DeliveryUnavailable, string> = {
  no_municipality: "Elige el municipio en la dirección de entrega.",
  municipality_not_covered: "Esta tienda no entrega en tu municipio.",
  no_location: "Marca tu dirección en el mapa para calcular la entrega.",
  store_without_location: "La tienda aún no ha marcado su ubicación en el mapa.",
  route_unavailable:
    "No se pudo calcular la ruta. Revisa el punto de entrega o vuelve a intentarlo.",
  too_far: "Tu dirección queda fuera del alcance de entrega de esta tienda.",
  no_price: "La entrega no tiene precio configurado.",
};

export type DeliveryQuote =
  { ok: true; amount: number; detail: string | null } | { ok: false; reason: DeliveryUnavailable };

export function quoteDelivery(input: {
  mode: DeliveryMode;
  tariff: DeliveryTariff;
  /** The shipping option's own price, used in `fixed` mode. */
  fixedAmount: number | null;
  municipality: string | null | undefined;
  routeKm?: number | null;
  destination: GeoPoint | null;
  origin: GeoPoint | null;
}): DeliveryQuote {
  if (input.mode === "fixed") {
    return input.fixedAmount === null ||
      !Number.isFinite(input.fixedAmount) ||
      input.fixedAmount < 0
      ? { ok: false, reason: "no_price" }
      : { ok: true, amount: input.fixedAmount, detail: null };
  }
  if (input.mode === "municipality") {
    const municipality = findMunicipality(input.municipality);
    if (!municipality) return { ok: false, reason: "no_municipality" };
    const fee = input.tariff.municipality_fees[municipality];
    return typeof fee === "number" && Number.isFinite(fee) && fee >= 0
      ? { ok: true, amount: fee, detail: municipality }
      : { ok: false, reason: "municipality_not_covered" };
  }
  if (!input.origin) return { ok: false, reason: "store_without_location" };
  if (!input.destination) return { ok: false, reason: "no_location" };
  // Charged per started tenth of a kilometre, the figure the buyer sees.
  const routed = input.tariff.distance.by_route === true;
  const measured = routed ? input.routeKm : distanceKm(input.origin, input.destination);
  if (measured == null || !Number.isFinite(measured) || measured < 0)
    return { ok: false, reason: "route_unavailable" };
  const km = Math.ceil(measured * 10) / 10;
  const { base, per_km, max_km } = input.tariff.distance;
  if (
    ![base, per_km, km].every((value) => Number.isFinite(value) && value >= 0) ||
    (!base && !per_km)
  ) {
    return { ok: false, reason: "no_price" };
  }
  if (max_km !== null && km > max_km) return { ok: false, reason: "too_far" };
  return {
    ok: true,
    amount: Math.round((base + per_km * km) * 100) / 100,
    detail: `${km.toFixed(1).replace(".", ",")} km${routed ? " por carretera" : ""}`,
  };
}
