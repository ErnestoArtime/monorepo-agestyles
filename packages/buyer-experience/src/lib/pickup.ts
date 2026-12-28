import type { QuoteOption } from "./shipping-plan";
import { shippingOptionAvailable } from "./shipping-plan";

/** How the buyer gets the order: asked before the address, which picking it up does not need. */
export type Receive = "delivery" | "pickup";

/** What the address of an order to be picked up says, to the store and in the receipt. */
export const PICKUP_ADDRESS = "Recogida en la tienda";

type NamedOption = QuoteOption & { name?: string | null };
export const isPickupOption = ({ name }: NamedOption) => /recogida/i.test(name ?? "");

/**
 * The ways to receive the whole cart. A way counts when every store of the cart offers it: with
 * only some, each store's options are chosen one by one in the next step, as always.
 */
export function receiveChoices(
  sellerIds: unknown,
  options: Record<string, NamedOption[]>,
): Receive[] {
  if (!Array.isArray(sellerIds) || !sellerIds.length) return ["delivery"];
  const all = (test: (option: NamedOption) => boolean) =>
    sellerIds.every((id) => (options[id] ?? []).some(test));
  const pickup = all((option) => isPickupOption(option) && shippingOptionAvailable(option));
  // Whether a store reaches the address is not known yet: here it is enough that it delivers.
  const someDelivery = sellerIds.some((id) => (options[id] ?? []).some((o) => !isPickupOption(o)));
  if (!pickup) return ["delivery"];
  return someDelivery ? ["delivery", "pickup"] : ["pickup"];
}

/** The options of each store for the chosen way; all of them where that way is not possible. */
export function optionsFor<T extends NamedOption>(
  receive: Receive,
  options: Record<string, T[]>,
): Record<string, T[]> {
  return Object.fromEntries(
    Object.entries(options).map(([seller, list]) => {
      const fitting = list.filter((option) => isPickupOption(option) === (receive === "pickup"));
      return [seller, fitting.some(shippingOptionAvailable) ? fitting : list];
    }),
  );
}

/** Where only one option can be chosen, it already is. */
export function onlyChoices(options: Record<string, NamedOption[]>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(options).flatMap(([seller, list]) => {
      const available = list.filter(shippingOptionAvailable);
      return available.length === 1 ? [[seller, available[0].id]] : [];
    }),
  );
}
