import { model } from "@medusajs/framework/utils";

/**
 * A product a store keeps on show when it is sold out, with «Avísame cuando vuelva» (AG-184). Any
 * other sold-out product stays hidden. Without `seller_id` it was chosen by the administration
 * before each store had its own list, and counts for every store that sells it.
 */
const RestockWatch = model
  .define("agestyles_restock_watch", {
    id: model.id({ prefix: "rwat" }).primaryKey(),
    product_id: model.text(),
    seller_id: model.text().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_restock_watch_product_seller",
      on: ["product_id", "seller_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);

export default RestockWatch;
