import { model } from "@medusajs/framework/utils";

/**
 * AG-224: what Mercur's `review` has no column for. The review itself, its rating, texts, status
 * and links stay in Mercur's module; this only adds how it is signed, the store's report and the
 * administration's decision, one row per review.
 */
const ReviewDetail = model
  .define("agestyles_review_detail", {
    id: model.id({ prefix: "revd" }).primaryKey(),
    review_id: model.text(),
    anonymous: model.boolean().default(false),
    edited_at: model.dateTime().nullable(),
    reported_at: model.dateTime().nullable(),
    report_reason: model.text().nullable(),
    moderated_at: model.dateTime().nullable(),
    moderated_by: model.text().nullable(),
    moderation_reason: model.text().nullable(),
  })
  .indexes([
    {
      name: "IDX_agestyles_review_detail_review",
      on: ["review_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ]);

export default ReviewDetail;
