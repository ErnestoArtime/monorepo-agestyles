import type { QuoteOption } from "./shipping-plan";
import { shippingOptionAvailable } from "./shipping-plan";

/** How the buyer gets each order: asked before the address, which picking it up does not need. */
export type Receive = "delivery" | "pickup";

/** What the address of an order to be picked up says, to the store and in the receipt. */
export const PICKUP_ADDRESS = "Recogida en la tienda";

type NamedOption = QuoteOption & { name?: string | null };
export const isPickupOption = ({ name }: NamedOption) => /recogida/i.test(name ?? "");

/** The ways each store of the cart offers; empty while it is not known which stores it has. */
export function receiveChoices(
  sellerIds: unknown,
  options: Record<string, NamedOption[]>,
): Record<string, Receive[]> {
  if (!Array.isArray(sellerIds)) return {};
  return Object.fromEntries(
    sellerIds.map((id: string) => {
      const list = options[id] ?? [];
      // Whether a store reaches the address is not known yet: here it is enough that it delivers.
      const delivery = list.some((option) => !isPickupOption(option));
      const pickup = list.some(
        (option) => isPickupOption(option) && shippingOptionAvailable(option),
      );
      return [
        id,
        pickup ? (delivery ? ["delivery", "pickup"] : ["pickup"]) : (["delivery"] as Receive[]),
      ];
    }),
  );
}

/** The options of each store for its chosen way; all of them where that way is not possible. */
export function optionsFor<T extends NamedOption>(
  receive: Record<string, Receive>,
  options: Record<string, T[]>,
): Record<string, T[]> {
  return Object.fromEntries(
    Object.entries(options).map(([seller, list]) => {
      const pickup = receive[seller] === "pickup";
      const fitting = list.filter((option) => isPickupOption(option) === pickup);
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
