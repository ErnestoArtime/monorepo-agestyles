import { MedusaService } from "@medusajs/framework/utils";
import ReviewDetail from "./models/review-detail";

export type ReviewDetailInput = {
  anonymous?: boolean;
  edited_at?: Date;
  reported_at?: Date;
  report_reason?: string;
  moderated_at?: Date;
  moderated_by?: string;
  moderation_reason?: string;
};

class ReviewDetailsService extends MedusaService({ ReviewDetail }) {
  /** Always called under the review's lock, so a review never gets two rows. */
  async save(reviewId: string, data: ReviewDetailInput) {
    const [row] = await this.listReviewDetails({ review_id: reviewId }, { take: 1 });
    if (row) await this.updateReviewDetails({ id: row.id, ...data });
    else await this.createReviewDetails({ review_id: reviewId, ...data });
  }
}

export default ReviewDetailsService;
