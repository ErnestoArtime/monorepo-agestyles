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

// Only the server talks to Ruta Habana. Cache distances briefly to share work between
// the shipping-options preview and the fulfillment provider. Never cache route geometry.
const routes = new Map<string, { until: number; result: Promise<number | null> }>();
async function roadKm(origin: GeoPoint, destination: GeoPoint): Promise<number | null> {
  const url = new URL("http://127.0.0.1:3108/api/route");
  url.search = new URLSearchParams({
    mode: "auto",
    alat: String(origin.lat),
    alon: String(origin.lng),
    blat: String(destination.lat),
    blon: String(destination.lng),
  }).toString();
  const key = url.search;
  const now = Date.now();
  const previous = routes.get(key);
  if (previous && previous.until > now) return previous.result;
  const result = (async () => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(4500), redirect: "error" });
      if (!response.ok) return null;
      const body = (await response.json()) as { routes?: { km?: number }[] };
      const km = body.routes?.[0]?.km;
      return typeof km === "number" && Number.isFinite(km) && km > 0 ? km : null;
    } catch {
      return null;
    }
  })();
  if (routes.size >= 256) routes.delete(routes.keys().next().value!);
  routes.set(key, { until: now + 60000, result });
  const clear = () => {
    if (routes.get(key)?.result === result) routes.delete(key);
  };
  if ((await result) === null) clear();
  else setTimeout(clear, 60000).unref();
  return result;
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
