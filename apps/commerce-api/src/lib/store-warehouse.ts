import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  createLocationFulfillmentSetWorkflow,
  createServiceZonesWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows";
import {
  createSellerShippingOptionsWorkflow,
  createSellerStockLocationsWorkflow,
} from "@mercurjs/core/workflows";
import { DELIVERY_PROVIDER, readDeliverySettings } from "./delivery";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Row[] }>;
};

const COUNTRY = "cu";
export const CURRENCY = "usd";
export const MANUAL_PROVIDER = "manual_manual";
export const alreadyLinked = (error: unknown) =>
  /exist|duplicate|multiple/i.test(String((error as Error)?.message));

const STORE_RULES = [
  { attribute: "enabled_in_store", value: "true", operator: "eq" as const },
  { attribute: "is_return", value: "false", operator: "eq" as const },
];

/** «Entrega a domicilio» with the store's own price, or calculated by the marketplace's rules. */
export const homeDeliveryOption = (
  common: { service_zone_id: string; shipping_profile_id: string },
  prices: Record<string, unknown>[] | null,
) => ({
  ...common,
  rules: STORE_RULES,
  name: "Entrega a domicilio",
  type: {
    code: "delivery",
    label: "A domicilio",
    description: "Entrega en tu dirección.",
  },
  ...(prices
    ? { price_type: "flat", provider_id: MANUAL_PROVIDER, prices }
    : {
        price_type: "calculated",
        provider_id: DELIVERY_PROVIDER,
        data: { id: "agestyles-delivery" },
      }),
});

/**
 * The warehouse of a store, with what it needs to sell: delivery area and shipping options.
 * Approving a store created none of it, so no new store could put a price (AG-202). It is made
 * the first time it is needed, which also covers the stores approved before.
 *
 * Every store gets «Recogida en tienda». Home delivery is only added while the marketplace
 * calculates it: with fixed prices each store writes its own in «Entrega a domicilio» (AG-212).
 */
export async function ensureStoreWarehouse(
  scope: Scope,
  sellerId: string,
): Promise<{ id: string; name: string | null }> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const container = scope as MedusaContainer;
  const current = async () => {
    const { data } = await query.graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id", "stock_location.name"],
      filters: { seller_id: sellerId },
    });
    return data[0]
      ? {
          id: data[0].stock_location_id as string,
          name: (data[0].stock_location?.name as string | undefined) ?? null,
        }
      : null;
  };
  const found = await current();
  if (found) return found;
  return scope.resolve(Modules.LOCKING).execute(
    `agestyles-warehouse:${sellerId}`,
    async () => {
      const made = await current();
      if (made) return made;
      const [{ data: sellers }, { data: stores }, { data: regions }, { data: profiles }] =
        await Promise.all([
          query.graph({ entity: "seller", fields: ["id", "name"], filters: { id: sellerId } }),
          query.graph({ entity: "store", fields: ["id", "default_sales_channel_id"] }),
          query.graph({ entity: "region", fields: ["id"] }),
          query.graph({ entity: "shipping_profile", fields: ["id", "type"] }),
        ]);
      const seller = sellers[0];
      const channel = stores[0]?.default_sales_channel_id as string | undefined;
      const profile = profiles.find((row) => row.type === "default") ?? profiles[0];
      if (!seller || !channel || !regions[0] || !profile)
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Tu tienda aún no se puede activar para vender. Escribe a AgeStyles.",
        );
      const name = `${seller.name} — Almacén`;
      const { result: locations } = await createSellerStockLocationsWorkflow(container).run({
        input: {
          seller_id: sellerId,
          locations: [
            { name, address: { address_1: "La Habana", city: "La Habana", country_code: COUNTRY } },
          ] as never,
        },
      });
      const locationId = (locations as { id: string }[])[0].id;
      // Unique in the whole marketplace, and two stores may be called the same.
      await createLocationFulfillmentSetWorkflow(container).run({
        input: {
          location_id: locationId,
          fulfillment_set_data: { name: `Entregas ${sellerId}`, type: "shipping" },
        },
      });
      const { data: withSet } = await query.graph({
        entity: "stock_location",
        fields: ["fulfillment_sets.id"],
        filters: { id: locationId },
      });
      const { result: zones } = await createServiceZonesWorkflow(container).run({
        input: {
          data: [
            {
              fulfillment_set_id: withSet[0].fulfillment_sets[0].id,
              name: `Cuba ${sellerId}`,
              geo_zones: [{ country_code: COUNTRY, type: "country" }],
            },
          ],
        },
      });
      const calculated = (await readDeliverySettings(scope)).mode !== "fixed";
      const link = scope.resolve(ContainerRegistrationKeys.LINK) as unknown as {
        create(input: unknown): Promise<unknown>;
      };
      for (const provider of calculated ? [MANUAL_PROVIDER, DELIVERY_PROVIDER] : [MANUAL_PROVIDER])
        await link
          .create({
            [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
            [Modules.FULFILLMENT]: { fulfillment_provider_id: provider },
          })
          .catch((error: unknown) => {
            if (!alreadyLinked(error)) throw error;
          });
      await linkSalesChannelsToStockLocationWorkflow(container).run({
        input: { id: locationId, add: [channel] },
      });
      const common = {
        service_zone_id: zones[0].id as string,
        shipping_profile_id: profile.id as string,
      };
      await createSellerShippingOptionsWorkflow(container).run({
        input: {
          seller_id: sellerId,
          shipping_options: [
            {
              ...common,
              rules: STORE_RULES,
              name: "Recogida en tienda",
              price_type: "flat",
              provider_id: MANUAL_PROVIDER,
              type: {
                code: "pickup",
                label: "Recogida",
                description: "Recoge tu pedido en la tienda.",
              },
              prices: [
                { currency_code: CURRENCY, amount: 0 },
                { region_id: regions[0].id, amount: 0 },
              ],
            },
            ...(calculated ? [homeDeliveryOption(common, null)] : []),
          ] as never,
        },
      });
      return { id: locationId, name };
    },
    { timeout: 20 },
  );
}
