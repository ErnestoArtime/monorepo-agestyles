import { model } from "@medusajs/framework/utils";

/**
 * How a store gets paid (AG-257). Every change is a new row and none is edited: the last one is in
 * force and the others say who changed the accounts and when. It is a table of its own because
 * the seller's metadata is public.
 */
const StorePayment = model
  .define("agestyles_store_payment", {
    id: model.id({ prefix: "spay" }).primaryKey(),
    seller_id: model.text(),
    accepts_cash: model.boolean().default(false),
    accounts: model.json(),
    /** `member` of the store or `user` of the marketplace administration. */
    changed_by_type: model.text(),
    changed_by: model.text(),
  })
  .indexes([{ name: "IDX_agestyles_store_payment_seller", on: ["seller_id", "created_at"] }]);

export default StorePayment;
