import { model } from "@medusajs/framework/utils";

/** The conversation of a request: what the store and the administration say, and each new state. */
const CatalogRequestMessage = model
  .define("agestyles_catalog_request_message", {
    id: model.id({ prefix: "ctmsg" }).primaryKey(),
    request_id: model.text(),
    author: model.enum(["store", "admin"]),
    author_id: model.text(),
    body: model.text().nullable(),
    /** State it moved the request to, if any. */
    status: model.text().nullable(),
    /** Write it belongs to: the same one sent twice is recorded once. */
    attempt: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_catalog_request_message_request",
      on: ["request_id"],
      unique: false,
      where: "deleted_at IS NULL",
    },
  ]);

export default CatalogRequestMessage;
