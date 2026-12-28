import { model } from "@medusajs/framework/utils";

/** The bytes of one file, apart so no list loads them. Private: never in the public media. */
const CatalogRequestContent = model.define("agestyles_catalog_request_content", {
  id: model.id({ prefix: "ctdata" }).primaryKey(),
  file_id: model.text().unique("IDX_agestyles_catalog_request_content_file_unique"),
  /** Base64, like the payment receipts. */
  content: model.text(),
});

export default CatalogRequestContent;
