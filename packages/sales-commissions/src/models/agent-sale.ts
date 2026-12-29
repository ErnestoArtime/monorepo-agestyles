import { model } from "@medusajs/framework/utils";

const AgentSale = model
  .define("agestyles_agent_sale", {
    id: model.id({ prefix: "asale" }).primaryKey(),
    seller_id: model.text(),
    agent_id: model.text(),
    source: model.enum(["manual", "online"]),
    order_id: model.text().nullable(),
    payment_method: model.enum(["cash", "transfer", "online"]),
    status: model.enum(["pending", "paid", "reversed"]),
    currency_code: model.text(),
    total: model.bigNumber(),
    lines: model.json(),
    note: model.text().nullable(),
    /** Attempt of the app that recorded it, so a repeated one is not a second sale (AG-195). */
    request_id: model.text().nullable(),
    /** Who bought, as «Clientes» knows them (AG-252): a phone in digits or a customer id. */
    buyer_key: model.text().nullable(),
    reversed_by: model.text().nullable(),
    reversed_at: model.dateTime().nullable(),
    /** Whether its units went back to the stock when it was reversed. */
    restocked: model.boolean().default(false),
  })
  .indexes([
    {
      name: "IDX_agestyles_agent_sale_request",
      on: ["seller_id", "request_id"],
      unique: true,
      where: "deleted_at IS NULL AND request_id IS NOT NULL",
    },
    {
      name: "IDX_agestyles_agent_sale_seller_created",
      on: ["seller_id", "created_at"],
      where: "deleted_at IS NULL",
    },
    { name: "IDX_agestyles_agent_sale_agent", on: ["agent_id"], where: "deleted_at IS NULL" },
  ]);

export default AgentSale;
