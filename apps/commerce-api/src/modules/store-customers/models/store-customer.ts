import { model } from "@medusajs/framework/utils";

/**
 * What one store wrote about one of its buyers (AG-227): a private note, or somebody added by
 * hand. Buyers without either have no row, the list is calculated from the store's orders.
 */
const StoreCustomer = model
  .define("agestyles_store_customer", {
    id: model.id({ prefix: "scus" }).primaryKey(),
    seller_id: model.text(),
    /** The phone in international digits (5351234567), or the customer id of who gave none. */
    buyer_key: model.text(),
    name: model.text().nullable(),
    note: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_store_customer_buyer",
      on: ["seller_id", "buyer_key"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);

export default StoreCustomer;
