import { model } from "@medusajs/framework/utils";

export default model
  .define("agestyles_store_application", {
    id: model.id({ prefix: "storeapp" }).primaryKey(),
    customer_id: model.text(),
    name: model.text(),
    description: model.text(),
    public_email: model.text(),
    whatsapp: model.text().nullable(),
    seller_id: model.text().nullable(),
    /** The address it was sent with, to find its store if the sending was cut short (AG-253). */
    handle: model.text().nullable(),
    /** Set while the administration waits for a corrected application (AG-253). */
    rejected_at: model.dateTime().nullable(),
    rejection_reason: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_store_application_customer",
      on: ["customer_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);
