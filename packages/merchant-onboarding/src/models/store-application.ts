import { model } from "@medusajs/framework/utils";

export default model
  .define("agestyles_store_application", {
    id: model.id({ prefix: "storeapp" }).primaryKey(),
    customer_id: model.text(),
    name: model.text(),
    description: model.text(),
    public_email: model.text(),
    seller_id: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_store_application_customer",
      on: ["customer_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);
