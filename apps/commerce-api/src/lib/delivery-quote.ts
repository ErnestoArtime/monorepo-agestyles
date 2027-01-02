import { createHash } from "node:crypto";
import type {
  DeliveryMode,
  DeliveryQuote,
  DeliveryTariff,
  GeoPoint,
} from "@agestyles/domain/delivery" with { "resolution-mode": "import" };

/**
 * The part of the delivery rules shared by the fulfillment provider (which runs inside the
 * fulfillment module, without access to other modules) and the store route. The pure rules are
 * ESM, so they are loaded with a cached dynamic import.
 */
type Rules = typeof import("@agestyles/domain/delivery", { with: { "resolution-mode": "import" } });
let rules: Promise<Rules> | undefined;
export const loadDeliveryRules = () =>
  (rules ??= import("@agestyles/domain/delivery") as unknown as Promise<Rules>);

export type CartDelivery = {
  by_location: Record<
    string,
    { mode: DeliveryMode; tariff: DeliveryTariff; origin: GeoPoint | null }
  >;
};

export type DeliveryAddress = {
  city?: string | null;
  metadata?: Record<string, unknown> | null;
} | null;

// Keep only a distance and an opaque key for each ordered pair. Pricing still uses
// the current tariff, including any changes to the store's maximum distance.
const freshMs = 15 * 60_000;
const maxAgeMs = 60 * 60_000;
type Journey = { km: number; measured: number };
const routes = new Map<string, { last?: Journey; pending?: Promise<number | null> }>();

async function measure(url: URL): Promise<number | null | "temporary"> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 150));
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2150), redirect: "error" });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429) return "temporary";
        if (response.status >= 500 || response.status === 408) continue;
        return null;
      }
      const body = (await response.json()) as { routes?: { km?: number }[] };
      const km = body.routes?.[0]?.km;
      return typeof km === "number" && Number.isFinite(km) && km > 0 ? km : null;
    } catch {
      /* Retry a transport failure once within the checkout latency budget. */
    }
  }
  return "temporary";
}

async function roadKm(origin: GeoPoint, destination: GeoPoint): Promise<number | null> {
  const url = new URL("http://127.0.0.1:3108/api/route");
  url.search = new URLSearchParams({
    mode: "auto",
    alat: String(origin.lat),
    alon: String(origin.lng),
    blat: String(destination.lat),
    blon: String(destination.lng),
  }).toString();
  const key = createHash("sha256").update(url.search).digest("hex");
  const entry = routes.get(key) ?? {};
  if (entry.pending) return entry.pending;
  if (entry.last && Date.now() - entry.last.measured < freshMs) return entry.last.km;
  if (!routes.has(key) && routes.size >= 256) routes.delete(routes.keys().next().value!);
  routes.set(key, entry);
  entry.pending = measure(url)
    .then((result) => {
      if (typeof result === "number") {
        entry.last = { km: result, measured: Date.now() };
        return result;
      }
      // Never override a definitive "no route" or renew the age after an outage.
      if (result === "temporary" && entry.last && Date.now() - entry.last.measured < maxAgeMs)
        return entry.last.km;
      if (routes.get(key) === entry) routes.delete(key);
      return null;
    })
    .finally(() => {
      entry.pending = undefined;
    });
  return entry.pending;
}

/** Price of one store's home delivery to the cart's address. */
export async function quoteFromLocation(input: {
  delivery: CartDelivery | undefined;
  locationId: string | undefined;
  optionData: Record<string, unknown> | null | undefined;
  address: DeliveryAddress | undefined;
}): Promise<DeliveryQuote> {
  const store = input.locationId ? input.delivery?.by_location[input.locationId] : undefined;
  if (!store) return { ok: false, reason: "no_price" };
  const { quoteDelivery, validPoint } = await loadDeliveryRules();
  const raw = input.optionData?.fixed_amount;
  const fixed =
    typeof raw === "number" || (typeof raw === "string" && raw.trim()) ? Number(raw) : NaN;
  const destination = validPoint(input.address?.metadata?.location);
  const routeKm =
    store.mode === "distance" && store.tariff.distance.by_route && store.origin && destination
      ? await roadKm(store.origin, destination)
      : null;
  return quoteDelivery({
    routeKm,
    mode: store.mode,
    tariff: store.tariff,
    fixedAmount: Number.isFinite(fixed) && fixed >= 0 ? fixed : null,
    municipality: input.address?.city,
    destination,
    origin: store.origin,
  });
}
