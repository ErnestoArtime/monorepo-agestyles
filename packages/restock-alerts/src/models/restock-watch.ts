import { model } from "@medusajs/framework/utils";

/**
 * A product the administration keeps on show when it is sold out, with «Avísame cuando vuelva».
 * Any other sold-out product stays hidden, as before.
 */
const RestockWatch = model
  .define("agestyles_restock_watch", {
    id: model.id({ prefix: "rwat" }).primaryKey(),
    product_id: model.text(),
    created_by: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_restock_watch_product",
      on: ["product_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);

export default RestockWatch;
