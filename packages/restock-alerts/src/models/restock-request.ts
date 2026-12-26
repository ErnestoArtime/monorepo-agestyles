import { model } from "@medusajs/framework/utils";

/**
 * A customer waiting for one option of a sold-out product. Rows are closed (`notified_at` or
 * `canceled_at`), never deleted: they are the measure of how much people want it.
 */
const RestockRequest = model
  .define("agestyles_restock_request", {
    id: model.id({ prefix: "rreq" }).primaryKey(),
    product_id: model.text(),
    variant_id: model.text(),
    customer_id: model.text(),
    notified_at: model.dateTime().nullable(),
    canceled_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_restock_request_pending",
      on: ["customer_id", "variant_id"],
      unique: true,
      where: "deleted_at IS NULL AND notified_at IS NULL AND canceled_at IS NULL",
    },
    {
      name: "IDX_agestyles_restock_request_product",
      on: ["product_id"],
      unique: false,
      where: "deleted_at IS NULL",
    },
  ]);

export default RestockRequest;
