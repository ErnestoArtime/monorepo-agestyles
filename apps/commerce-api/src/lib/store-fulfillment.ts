import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

/**
 * What a store really offers in the purchase: pickup, delivery or both (AG-257). Its information
 * used to have switches of its own and could promise what the checkout did not offer, so wherever
 * it is read the shipping options decide.
 */
type Scope = Pick<MedusaContainer, "resolve">;
export type ShippingRule = { id?: string; attribute: string; operator: string; value: unknown };
export type OptionLike = {
  name?: string | null;
  type?: { code?: string | null } | null;
  rules?: ShippingRule[] | null;
};
export type Fulfillment = { pickup: boolean; delivery: boolean };

export const VISIBLE = "enabled_in_store";

const rule = (option: OptionLike, attribute: string) =>
  (option.rules ?? []).find((row) => row?.attribute === attribute);

/** Medusa hides an option from buyers with a rule; without it, it is shown. */
export const isShown = (option: OptionLike) => {
  const visible = rule(option, VISIBLE);
  return !visible || String(visible.value) === "true";
};

const isDelivery = ({ name, type }: OptionLike) =>
  type?.code === "delivery" || /domicilio/i.test(name ?? "");
export const isPickup = (option: OptionLike) =>
  !isDelivery(option) &&
  String(rule(option, "is_return")?.value) !== "true" &&
  (option.type?.code === "pickup" || /recogida/i.test(option.name ?? ""));

/** Null while the store has no options: it cannot sell yet and only what it said is known. */
export function offeredBy(options: OptionLike[]): Fulfillment | null {
  const known = options.filter((option) => isPickup(option) || isDelivery(option));
  if (!known.length) return null;
  const shown = known.filter(isShown);
  return { pickup: shown.some(isPickup), delivery: shown.some(isDelivery) };
}

export const OPTION_FIELDS = ["name", "type.code", "rules.attribute", "rules.value"];

export async function storeFulfillment(scope: Scope, sellerId: string) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
    }): Promise<{ data: { shipping_option?: OptionLike | null }[] }>;
  };
  const { data } = await query.graph({
    entity: "shipping_option_seller",
    fields: OPTION_FIELDS.map((field) => `shipping_option.${field}`),
    filters: { seller_id: sellerId },
  });
  return offeredBy(data.flatMap((row) => (row.shipping_option ? [row.shipping_option] : [])));
}
