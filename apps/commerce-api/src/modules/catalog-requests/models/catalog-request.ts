import { model } from "@medusajs/framework/utils";

/** A store asks AgeStyles to prepare its catalogue (AG-223). At most one open per store. */
const CatalogRequest = model
  .define("agestyles_catalog_request", {
    id: model.id({ prefix: "ctreq" }).primaryKey(),
    seller_id: model.text(),
    /** Member who opened it. */
    requested_by: model.text(),
    status: model
      .enum(["draft", "received", "preparing", "needs_info", "ready", "rejected", "canceled"])
      .default("draft"),
    /** Currency of the prices in the files. */
    currency: model.enum(["usd", "cup"]),
    note: model.text().nullable(),
    links: model.json(),
    sent_at: model.dateTime().nullable(),
    closed_at: model.dateTime().nullable(),
    /** The daily job removed the files, 60 days after closing. */
    files_deleted_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_catalog_request_open_unique",
      on: ["seller_id"],
      unique: true,
      where: "deleted_at IS NULL AND status IN ('draft', 'received', 'preparing', 'needs_info')",
    },
    {
      name: "IDX_agestyles_catalog_request_status",
      on: ["status"],
      unique: false,
      where: "deleted_at IS NULL",
    },
  ]);

export default CatalogRequest;
