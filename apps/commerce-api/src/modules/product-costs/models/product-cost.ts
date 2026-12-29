import { model } from "@medusajs/framework/utils";

/**
 * What a variant cost its store (AG-249). In a table of its own and not in the metadata of the
 * offer or the variant, because buyers and the whole team can read those.
 */
const ProductCost = model
  .define("agestyles_product_cost", {
    id: model.id({ prefix: "pcost" }).primaryKey(),
    seller_id: model.text(),
    variant_id: model.text(),
    /** In USD cents, so it never drifts. */
    cents: model.number(),
    updated_by: model.text(),
  })
  .indexes([
    {
      name: "IDX_agestyles_product_cost_variant",
      on: ["seller_id", "variant_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);

export default ProductCost;
