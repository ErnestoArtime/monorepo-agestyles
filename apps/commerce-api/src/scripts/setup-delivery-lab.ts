import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  createSellerShippingOptionsWorkflow,
  updateSellersWorkflow,
} from "@mercurjs/core/workflows";
import {
  deliveryOptionsStatus,
  switchDeliveryOptions,
  writeDeliverySettings,
  writeStoreDelivery,
} from "../lib/delivery";

/**
 * Disposable-lab fixture for the delivery pricing checks (AG-77): gives the two lab sellers a
 * «Entrega a domicilio» option and puts the marketplace in the mode named by DELIVERY_SCENARIO
 * (municipality | distance | fixed | restore). Refuses to run outside the isolated lab.
 */
const SELLERS = [
  { handle: "agestyles-lab-a2", suffix: "A2", location: { lat: 23.1353, lng: -82.3597 } },
  { handle: "agestyles-lab-b2", suffix: "B2", location: { lat: 23.1175, lng: -82.4241 } },
];

export default async function setupDeliveryLab({ container }: ExecArgs) {
  const database = new URL(process.env.DATABASE_URL ?? "");
  if (
    database.hostname !== "127.0.0.1" ||
    database.port !== "15472" ||
    database.pathname !== "/agestyles_mercur_lab"
  ) {
    throw new Error("Refusing to change delivery options outside the isolated Mercur lab");
  }
  const scenario = process.env.DELIVERY_SCENARIO ?? "municipality";
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id"],
    filters: { currency_code: "eur" },
  });
  const regionId = (regions[0] as { id: string }).id;

  const sellerIds: Record<string, string> = {};
  for (const fixture of SELLERS) {
    const { data: sellers } = await query.graph({
      entity: "seller",
      fields: ["id", "metadata"],
      filters: { handle: fixture.handle },
    });
    const seller = sellers[0] as { id: string; metadata?: Record<string, unknown> | null };
    sellerIds[fixture.suffix] = seller.id;
    await updateSellersWorkflow(container).run({
      input: {
        selector: { id: seller.id },
        update: {
          metadata: { ...(seller.metadata ?? {}), agestyles_info: { location: fixture.location } },
        },
      },
    });
    const { data: existing } = await query.graph({
      entity: "shipping_option",
      fields: ["id"],
      filters: { name: `AgeStyles Lab ${fixture.suffix} Entrega a domicilio` },
    });
    if (existing.length) continue;
    const { data: standard } = await query.graph({
      entity: "shipping_option",
      fields: ["service_zone_id", "shipping_profile_id"],
      filters: { name: `AgeStyles Lab ${fixture.suffix} Standard Shipping` },
    });
    const base = standard[0] as { service_zone_id: string; shipping_profile_id: string };
    await createSellerShippingOptionsWorkflow(container).run({
      input: {
        seller_id: seller.id,
        shipping_options: [
          {
            name: `AgeStyles Lab ${fixture.suffix} Entrega a domicilio`,
            price_type: "flat",
            provider_id: "manual_manual",
            service_zone_id: base.service_zone_id,
            shipping_profile_id: base.shipping_profile_id,
            type: {
              label: "A domicilio",
              description: "Entrega en tu dirección.",
              code: "delivery",
            },
            prices: [
              { currency_code: "eur", amount: 5 },
              { region_id: regionId, amount: 5 },
            ],
            rules: [
              { attribute: "enabled_in_store", value: "true", operator: "eq" },
              { attribute: "is_return", value: "false", operator: "eq" },
            ],
          },
        ],
      },
    });
  }

  if (scenario === "restore") {
    console.info(
      JSON.stringify({ scenario, ...(await switchDeliveryOptions(container, "restore")) }),
    );
    return;
  }
  const result = await switchDeliveryOptions(container, "apply");
  const fees = { Playa: 3, Cerro: 2 };
  if (scenario === "municipality") {
    await writeDeliverySettings(container, {
      mode: "municipality",
      allow_store_prices: true,
      municipality_fees: fees,
    });
    await writeStoreDelivery(container, sellerIds.B2, {
      use_own: true,
      municipality_fees: { Playa: 6 },
    });
    await writeStoreDelivery(container, sellerIds.A2, { use_own: false });
  } else if (scenario === "distance") {
    const distance = { base: 1, per_km: 0.5, max_km: 20 };
    await writeDeliverySettings(container, {
      mode: "distance",
      allow_store_prices: true,
      distance,
    });
    await writeStoreDelivery(container, sellerIds.B2, {
      use_own: true,
      distance: { base: 2, per_km: 1, max_km: null },
    });
    await writeStoreDelivery(container, sellerIds.A2, { use_own: false });
  } else {
    await writeDeliverySettings(container, { mode: "fixed" });
  }
  console.info(
    JSON.stringify({ scenario, ...result, ...(await deliveryOptionsStatus(container)) }),
  );
}
