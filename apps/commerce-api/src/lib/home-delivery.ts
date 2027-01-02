import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateShippingOptionsWorkflow } from "@medusajs/medusa/core-flows";
import { createSellerShippingOptionsWorkflow } from "@mercurjs/core/workflows";
import { DELIVERY_PROVIDER, isHomeDelivery, readDeliverySettings } from "./delivery";
import { parseHomeDelivery, parsePickup } from "./home-delivery-rules";
import { isPickup, isShown, VISIBLE, type ShippingRule } from "./store-fulfillment";
import {
  hasPickupPlace,
  parseInfoBody,
  readSellerInfo,
  validatePickupMode,
  writeSellerInfo,
} from "./store-info";
import {
  alreadyLinked,
  CURRENCY,
  ensureStoreWarehouse,
  homeDeliveryOption,
  MANUAL_PROVIDER,
} from "./store-warehouse";

/**
 * Whether a store takes its orders home and, while the marketplace uses a fixed price per store,
 * how much it charges (AG-212), and whether they can be picked up and where (AG-257).
 *
 * Turning it off keeps the option and hides it with Medusa's own `enabled_in_store` rule, so past
 * orders still point to it.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Option = {
  id: string;
  name: string;
  price_type: string;
  type?: { code?: string | null } | null;
  prices?: { amount: number; currency_code: string }[];
  rules?: ShippingRule[];
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};

const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
/** The rules of an option, now shown to buyers or hidden from them. */
const withVisible = (option: Option, shown: boolean) => {
  const rules = option.rules ?? [];
  return [
    ...rules.filter((rule) => rule?.attribute !== VISIBLE),
    {
      ...rules.find((rule) => rule?.attribute === VISIBLE),
      attribute: VISIBLE,
      operator: "eq",
      value: String(shown),
    },
  ].map(({ id, attribute, operator, value }) => ({
    ...(id ? { id } : {}),
    attribute,
    operator,
    value,
  }));
};

/** Service zones of the store with its home delivery and pickup options. */
async function storeOptions(scope: Scope, sellerId: string) {
  const graph = graphOf(scope);
  const { data: links } = await graph.graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: sellerId },
  });
  const none = { options: [] as Option[], pickups: [] as Option[] };
  if (!links.length) return { zones: [] as string[], ...none };
  const { data: locations } = await graph.graph({
    entity: "stock_location",
    fields: ["id", "fulfillment_sets.service_zones.id"],
    filters: { id: links.map((row) => row.stock_location_id) },
  });
  const zones = locations.flatMap((location) =>
    (location.fulfillment_sets ?? []).flatMap((set: any) =>
      (set?.service_zones ?? []).map((zone: { id: string }) => zone.id),
    ),
  ) as string[];
  if (!zones.length) return { zones, ...none };
  const { data } = await graph.graph({
    entity: "shipping_option",
    fields: [
      "id",
      "name",
      "price_type",
      "type.code",
      "prices.amount",
      "prices.currency_code",
      "rules.id",
      "rules.attribute",
      "rules.operator",
      "rules.value",
    ],
    filters: { service_zone_id: zones },
  });
  const all = data as Option[];
  return { zones, options: all.filter(isHomeDelivery), pickups: all.filter(isPickup) };
}

export async function readHomeDelivery(scope: Scope, sellerId: string) {
  const [{ mode }, { options }, info] = await Promise.all([
    readDeliverySettings(scope),
    storeOptions(scope, sellerId),
    readSellerInfo(scope, sellerId),
  ]);
  const active = options.filter(isShown);
  const amount = (active[0] ?? options[0])?.prices?.find(
    (price) => price.currency_code === CURRENCY,
  )?.amount;
  const offered = active.length > 0;
  const { pickup, delivery_note } = info.fulfillment;
  const placed = hasPickupPlace(info);
  return {
    mode,
    offered,
    pickup,
    delivery_note,
    area: info.address.area,
    reference: info.address.reference,
    location_public: info.location_public,
    pickup_reference: info.pickup_reference ?? null,
    has_whatsapp: Boolean(info.whatsapp),
    line: info.address.line,
    city: info.address.city,
    location: info.location,
    price: mode === "fixed" && amount !== undefined ? Number(amount) : null,
    // «Solo recogida» is also an answer, once the buyer knows where (AG-257).
    decided: pickup ? placed : offered,
  };
}

export async function writeHomeDelivery(scope: Scope, sellerId: string, body: unknown) {
  const container = scope as MedusaContainer;
  const fixed = (await readDeliverySettings(scope)).mode === "fixed";
  const { offered, price } = parseHomeDelivery(body, fixed);
  const place = parsePickup(body, offered);
  // Also for «solo recogida»: made later, it would come with the delivery the store refused.
  const warehouse = await ensureStoreWarehouse(scope, sellerId);
  await scope.resolve(Modules.LOCKING).execute(
    `agestyles-home-delivery:${sellerId}`,
    async () => {
      // Read inside the lock: a second tap must not create a second option.
      const { zones, options, pickups } = await storeOptions(scope, sellerId);
      // Without a choice of its own, a store that does not deliver can only be picked up from.
      const pickup = place ? place.pickup : !offered || null;
      if (pickup && !pickups.length)
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Tu tienda no tiene preparada la recogida. Escribe a AgeStyles.",
        );
      const info = await readSellerInfo(scope, sellerId);
      const input = body as Record<string, unknown>;
      const next =
        place?.pickup || place?.privateOrigin
          ? {
              ...info,
              location_public: place.location_public,
              pickup_reference:
                place.pickup_mode === undefined && !place.location_public
                  ? info.pickup_reference
                  : place.pickup_reference,
              address: { ...info.address, area: place.area, reference: place.reference },
              fulfillment: { ...info.fulfillment, pickup: place.pickup },
            }
          : info;
      if ((place?.pickup || place?.privateOrigin) && place.pickup_mode !== undefined) {
        const updated = await parseInfoBody({
          address: { line: input.line, city: input.city },
          location: input.location,
        });
        if ("line" in input) next.address.line = updated.address.line;
        if ("city" in input) next.address.city = updated.address.city;
        if ("location" in input) next.location = updated.location;
        if (place.privateOrigin && !updated.location)
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            "Marca el punto privado de salida.",
          );
        validatePickupMode(next, place.pickup_mode);
      }
      const graph = graphOf(scope);
      const { data: regions } = await graph.graph({ entity: "region", fields: ["id"] });
      const prices =
        price === null
          ? []
          : [
              { currency_code: CURRENCY, amount: price },
              { region_id: regions[0]?.id as string, amount: price },
            ];
      if (options.length) {
        await updateShippingOptionsWorkflow(container).run({
          input: options.map((option) => ({
            id: option.id,
            rules: withVisible(option, offered),
            ...(offered && fixed
              ? {
                  price_type: "flat",
                  provider_id: MANUAL_PROVIDER,
                  data: { id: "manual-fulfillment" },
                  prices,
                }
              : {}),
          })) as never,
        });
      } else if (offered) {
        const { data: profiles } = await graph.graph({
          entity: "shipping_profile",
          fields: ["id", "type"],
        });
        const profile = profiles.find((row) => row.type === "default") ?? profiles[0];
        if (!zones[0] || !profile)
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            "Tu tienda aún no se puede activar para vender. Escribe a AgeStyles.",
          );
        if (!fixed) await linkProvider(scope, warehouse.id);
        await createSellerShippingOptionsWorkflow(container).run({
          input: {
            seller_id: sellerId,
            shipping_options: [
              homeDeliveryOption(
                { service_zone_id: zones[0], shipping_profile_id: profile.id },
                fixed ? prices : null,
              ),
            ] as never,
          },
        });
      }
      if (pickup !== null) {
        const changed = pickups.filter((option) => isShown(option) !== pickup);
        if (changed.length)
          await updateShippingOptionsWorkflow(container).run({
            input: changed.map((option) => ({
              id: option.id,
              rules: withVisible(option, pickup),
            })) as never,
          });
      }
      // «Información de la tienda» keeps the same: it is what a store without options shows.
      await writeSellerInfo(scope, sellerId, {
        ...next,
        fulfillment: {
          delivery: offered,
          pickup: pickup ?? info.fulfillment.pickup,
          delivery_note: place ? place.delivery_note : info.fulfillment.delivery_note,
        },
      });
    },
    { timeout: 20 },
  );
  return readHomeDelivery(scope, sellerId);
}

async function linkProvider(scope: Scope, locationId: string) {
  const link = scope.resolve(ContainerRegistrationKeys.LINK) as unknown as {
    create(input: unknown): Promise<unknown>;
  };
  await link
    .create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: DELIVERY_PROVIDER },
    })
    .catch((error: unknown) => {
      if (!alreadyLinked(error)) throw error;
    });
}
