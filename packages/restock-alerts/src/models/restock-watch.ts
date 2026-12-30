import { model } from "@medusajs/framework/utils";

/**
 * What a store chose for one of its products when it is sold out (AG-184, AG-256), see `WatchMode`.
 * Without a row, only what has several sizes or units offers the alert. Without `seller_id` it was chosen by the administration
 * before each store had its own list, and counts for every store that sells it.
 */
const RestockWatch = model
  .define("agestyles_restock_watch", {
    id: model.id({ prefix: "rwat" }).primaryKey(),
    product_id: model.text(),
    seller_id: model.text().nullable(),
    created_by: model.text().nullable(),
    mode: model.text().default("shown"),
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
