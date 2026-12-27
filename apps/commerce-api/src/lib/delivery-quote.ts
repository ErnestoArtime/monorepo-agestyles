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
  return quoteDelivery({
    mode: store.mode,
    tariff: store.tariff,
    fixedAmount: Number.isFinite(fixed) && fixed >= 0 ? fixed : null,
    municipality: input.address?.city,
    destination: validPoint(input.address?.metadata?.location),
    origin: store.origin,
  });
}
