import { model } from "@medusajs/framework/utils";

const Withdrawal = model
  .define("agestyles_commission_withdrawal", {
    id: model.id({ prefix: "cwdraw" }).primaryKey(),
    seller_id: model.text(),
    agent_id: model.text(),
    amount: model.bigNumber(),
    currency_code: model.text(),
    status: model.enum(["requested", "paid", "rejected"]),
    confirmed_by: model.text().nullable(),
    confirmed_at: model.dateTime().nullable(),
    note: model.text().nullable(),
    /** Attempt of a payment the store recorded without a request, so it is paid once (AG-252). */
    request_id: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_commission_withdrawal_request",
      on: ["seller_id", "request_id"],
      unique: true,
      where: "deleted_at IS NULL AND request_id IS NOT NULL",
    },
    {
      name: "IDX_agestyles_commission_withdrawal_seller",
      on: ["seller_id", "status"],
      where: "deleted_at IS NULL",
    },
  ]);

export default Withdrawal;
