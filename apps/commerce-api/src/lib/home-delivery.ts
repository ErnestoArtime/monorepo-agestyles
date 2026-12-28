import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateShippingOptionsWorkflow } from "@medusajs/medusa/core-flows";
import { createSellerShippingOptionsWorkflow } from "@mercurjs/core/workflows";
import { DELIVERY_PROVIDER, isHomeDelivery, readDeliverySettings } from "./delivery";
import { parseHomeDelivery } from "./home-delivery-rules";
import { readSellerInfo, writeSellerInfo } from "./store-info";
import {
  alreadyLinked,
  CURRENCY,
  ensureStoreWarehouse,
  homeDeliveryOption,
  MANUAL_PROVIDER,
} from "./store-warehouse";

/**
 * Whether a store takes its orders home and, while the marketplace uses a fixed price per store,
 * how much it charges (AG-212). New stores are born with pickup only and nobody could add it.
 *
 * Turning it off keeps the option and hides it with Medusa's own `enabled_in_store` rule, so past
 * orders still point to it.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Rule = { id?: string; attribute: string; operator: string; value: unknown };
type Option = {
  id: string;
  name: string;
  price_type: string;
  type?: { code?: string | null } | null;
  prices?: { amount: number; currency_code: string }[];
  rules?: Rule[];
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};

const VISIBLE = "enabled_in_store";
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
const isOn = (option: Option) =>
  !(option.rules ?? []).some(
    (rule) => rule?.attribute === VISIBLE && String(rule.value) !== "true",
  );

/** Service zones of the store and its home delivery options in them. */
async function storeOptions(scope: Scope, sellerId: string) {
  const graph = graphOf(scope);
  const { data: links } = await graph.graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: sellerId },
  });
  if (!links.length) return { zones: [] as string[], options: [] as Option[] };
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
  if (!zones.length) return { zones, options: [] as Option[] };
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
  return { zones, options: (data as Option[]).filter(isHomeDelivery) };
}

export async function readHomeDelivery(scope: Scope, sellerId: string) {
  const [{ mode }, { options }, info] = await Promise.all([
    readDeliverySettings(scope),
    storeOptions(scope, sellerId),
    readSellerInfo(scope, sellerId),
  ]);
  const active = options.filter(isOn);
  const amount = (active[0] ?? options[0])?.prices?.find(
    (price) => price.currency_code === CURRENCY,
  )?.amount;
  const offered = active.length > 0;
  return {
    mode,
    offered,
    price: mode === "fixed" && amount !== undefined ? Number(amount) : null,
    // «Solo recogida» is also an answer: the first steps stop asking for it.
    decided: offered || (info.fulfillment.pickup && !info.fulfillment.delivery),
  };
}

export async function writeHomeDelivery(scope: Scope, sellerId: string, body: unknown) {
  const container = scope as MedusaContainer;
  const fixed = (await readDeliverySettings(scope)).mode === "fixed";
  const { offered, price } = parseHomeDelivery(body, fixed);
  const warehouse = offered ? await ensureStoreWarehouse(scope, sellerId) : null;
  await scope.resolve(Modules.LOCKING).execute(
    `agestyles-home-delivery:${sellerId}`,
    async () => {
      // Read inside the lock: a second tap must not create a second option.
      const { zones, options } = await storeOptions(scope, sellerId);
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
            rules: [
              ...(option.rules ?? []).filter((rule) => rule?.attribute !== VISIBLE),
              {
                ...(option.rules ?? []).find((rule) => rule?.attribute === VISIBLE),
                attribute: VISIBLE,
                operator: "eq",
                value: String(offered),
              },
            ].map(({ id, attribute, operator, value }) => ({
              ...(id ? { id } : {}),
              attribute,
              operator,
              value,
            })),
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
        if (!fixed && warehouse) await linkProvider(scope, warehouse.id);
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
      // «Información de la tienda» says the same to the buyer.
      const info = await readSellerInfo(scope, sellerId);
      if (info.fulfillment.delivery !== offered || (!offered && !info.fulfillment.pickup))
        await writeSellerInfo(scope, sellerId, {
          ...info,
          fulfillment: {
            ...info.fulfillment,
            delivery: offered,
            pickup: info.fulfillment.pickup || !offered,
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
