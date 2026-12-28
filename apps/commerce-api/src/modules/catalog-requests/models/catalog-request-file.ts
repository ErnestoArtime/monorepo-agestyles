import { model } from "@medusajs/framework/utils";

/** What a list needs to know about a file; its bytes are in `agestyles_catalog_request_content`. */
const CatalogRequestFile = model
  .define("agestyles_catalog_request_file", {
    id: model.id({ prefix: "ctfile" }).primaryKey(),
    request_id: model.text(),
    name: model.text(),
    mime: model.text(),
    size: model.number(),
    sha256: model.text(),
  })
  .indexes([
    {
      name: "IDX_agestyles_catalog_request_file_request",
      on: ["request_id"],
      unique: false,
      where: "deleted_at IS NULL",
    },
  ]);

export default CatalogRequestFile;
