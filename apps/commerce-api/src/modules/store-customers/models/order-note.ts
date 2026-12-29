import { model } from "@medusajs/framework/utils";

/**
 * What the store wrote for itself about an order (AG-251). It is not in the order's metadata
 * because the buyer's own app reads that.
 */
const OrderNote = model
  .define("agestyles_order_note", {
    id: model.id({ prefix: "onote" }).primaryKey(),
    seller_id: model.text(),
    order_id: model.text(),
    note: model.text(),
    /** Team member who wrote it last. */
    updated_by: model.text(),
  })
  .indexes([
    {
      name: "IDX_agestyles_order_note_order",
      on: ["order_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);

export default OrderNote;
