import { Module } from "@medusajs/framework/utils";
import ReviewDetailsService from "./service";

export const AGESTYLES_REVIEW_DETAILS_MODULE = "agestylesReviewDetails";

export default Module(AGESTYLES_REVIEW_DETAILS_MODULE, { service: ReviewDetailsService });
