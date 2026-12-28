import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows";

type Scope = Pick<MedusaContainer, "resolve">;
type Item = {
  id: string;
  quantity: number;
  unit_price: number;
  is_custom_price?: boolean;
  offer?: { id?: string } | null;
};
type Cart = {
  id: string;
  completed_at?: string | null;
  currency_code: string;
  region_id?: string | null;
  items?: Item[];
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: unknown[] }>;
};

const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function readCart(scope: Scope, cartId: string): Promise<Cart | undefined> {
  const { data } = await graphOf(scope).graph({
    entity: "cart",
    fields: [
      "id",
      "completed_at",
      "currency_code",
      "region_id",
      "items.id",
      "items.quantity",
      "items.unit_price",
      "items.is_custom_price",
      "items.offer.id",
    ],
    filters: { id: cartId },
  });
  return data[0] as Cart | undefined;
}

/**
 * Medusa prices a line when it is added or its quantity changes, and completes the cart with
 * whatever it kept: a sale that ended (or started) yesterday would still be charged the old way
 * (AG-225). Prices the lines again when one is out of date; true when some line changed.
 */
export async function refreshStalePrices(scope: Scope, cartId: string): Promise<boolean> {
  const cart = await readCart(scope, cartId);
  const items = (cart?.items ?? []).filter((item) => item?.offer?.id && !item.is_custom_price);
  if (!cart || cart.completed_at || !items.length) return false;
  const { data: offers } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["id", "product_variant.price_set.id"],
    filters: { id: [...new Set(items.map((item) => item.offer!.id!))] },
  });
  const sets = new Map(
    (offers as { id: string; product_variant?: { price_set?: { id?: string } } }[]).map((offer) => [
      offer.id,
      offer.product_variant?.price_set?.id,
    ]),
  );
  const pricing = scope.resolve(Modules.PRICING);
  const current = await Promise.all(
    items.map(async (item) => {
      const set = sets.get(item.offer!.id!);
      if (!set) return true;
      const [price] = await pricing.calculatePrices(
        { id: [set] },
        {
          context: {
            currency_code: cart.currency_code,
            ...(cart.region_id ? { region_id: cart.region_id } : {}),
            offer_id: item.offer!.id!,
            quantity: Number(item.quantity),
          },
        },
      );
      return (
        price?.calculated_amount == null ||
        Number(price.calculated_amount) === Number(item.unit_price)
      );
    }),
  );
  if (current.every(Boolean)) return false;
  await refreshCartItemsWorkflow(scope as MedusaContainer).run({
    input: { cart_id: cartId, force_refresh: true },
  });
  const after = new Map(
    (await readCart(scope, cartId))?.items?.map((item) => [item.id, Number(item.unit_price)]),
  );
  return items.some((item) => after.get(item.id) !== Number(item.unit_price));
}
