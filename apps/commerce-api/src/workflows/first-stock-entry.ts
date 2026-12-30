import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { Modules } from "@medusajs/framework/utils";
import {
  createInventoryLevelsStep,
  createRemoteLinkStep,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows";
import { createSellerInventoryItemsWorkflow } from "@mercurjs/core/workflows";
import { MercurModules } from "@mercurjs/types";
import { createMovementStep, type RecordInventoryMovementInput } from "./record-inventory-movement";

export type FirstStockEntryInput = {
  movement: Omit<RecordInventoryMovementInput, "inventory_item_id">;
  /** Null when the variant never had one: it is made here, with its units. */
  inventory_item_id: string | null;
  /** The item to make: Medusa keeps SKUs unique among all the stores. */
  item: { sku: string; title: string };
  /** What has to point to the item so carts and orders count the same units. */
  link_variant_id: string | null;
  link_offer_id: string | null;
  /** The item existed without an owner. */
  link_seller: boolean;
};

/**
 * The first units of a piece in a warehouse (AG-259): the level, with its item if there was none,
 * and the «alta» of the history. All or nothing, so there is never stock without its movement.
 */
export const firstStockEntryWorkflow = createWorkflow(
  "agestyles-first-stock-entry",
  (input: FirstStockEntryInput) => {
    const level = transform({ input }, ({ input }) => ({
      location_id: input.movement.location_id,
      stocked_quantity: input.movement.quantity_after,
    }));
    const created = when({ input }, ({ input }) => !input.inventory_item_id).then(() =>
      createSellerInventoryItemsWorkflow.runAsStep({
        input: transform({ input, level }, ({ input, level }) => ({
          seller_id: input.movement.seller_id,
          inventory_items: [{ ...input.item, requires_shipping: true, location_levels: [level] }],
        })) as never,
      }),
    );
    when({ input }, ({ input }) => !!input.inventory_item_id).then(() => {
      createInventoryLevelsStep(
        transform({ input, level }, ({ input, level }) => [
          { ...level, inventory_item_id: input.inventory_item_id! },
        ]),
      );
    });
    const itemId = transform(
      { input, created },
      ({ input, created }) =>
        input.inventory_item_id ?? (created as unknown as { id: string }[])[0].id,
    );
    const links = transform({ input, itemId }, ({ input, itemId }) => [
      ...(input.link_variant_id
        ? [
            {
              [Modules.PRODUCT]: { variant_id: input.link_variant_id },
              [Modules.INVENTORY]: { inventory_item_id: itemId },
              data: { required_quantity: 1 },
            },
          ]
        : []),
      ...(input.link_offer_id
        ? [
            {
              [MercurModules.OFFER]: { offer_id: input.link_offer_id },
              [Modules.INVENTORY]: { inventory_item_id: itemId },
              data: { required_quantity: 1 },
            },
          ]
        : []),
      ...(input.link_seller
        ? [
            {
              [Modules.INVENTORY]: { inventory_item_id: itemId },
              [MercurModules.SELLER]: { seller_id: input.movement.seller_id },
            },
          ]
        : []),
    ]);
    when({ links }, ({ links }) => links.length > 0).then(() => {
      createRemoteLinkStep(links as never);
    });
    when({ input }, ({ input }) => !!input.link_variant_id).then(() => {
      updateProductVariantsWorkflow.runAsStep({
        input: transform({ input }, ({ input }) => ({
          product_variants: [{ id: input.link_variant_id!, manage_inventory: true }],
        })),
      });
    });
    const movement = createMovementStep(
      transform({ input, itemId }, ({ input, itemId }) => ({
        ...input.movement,
        inventory_item_id: itemId,
      })),
    );
    return new WorkflowResponse(movement);
  },
);
