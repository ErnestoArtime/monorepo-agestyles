import { model } from "@medusajs/framework/utils";

const AdminReturnAttempt = model
  .define("agestyles_admin_return_attempt", {
    id: model.id({ prefix: "ra" }).primaryKey(),
    order_id: model.text(),
    attempt_id: model.text(),
    item_id: model.text(),
    quantity: model.number(),
    expected_remaining: model.number(),
    reason: model.text(),
    location_id: model.text(),
    created_by: model.text(),
    receipt_id: model.text().nullable(),
  })
  .indexes([
    { name: "IDX_age_return_attempt_key", on: ["order_id", "attempt_id"], unique: true },
    {
      name: "IDX_age_return_attempt_pending_line",
      on: ["order_id", "item_id"],
      unique: true,
      where: "receipt_id IS NULL AND deleted_at IS NULL",
    },
  ]);

export default AdminReturnAttempt;
