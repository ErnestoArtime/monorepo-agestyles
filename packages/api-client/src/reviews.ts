import type { StoreClient } from "./transport";

/** Reviews of delivered orders (AG-224): what the screens of Tienda and Negocio share. */
export type Rating = { average: number; count: number };

export type PublicReview = {
  id: string;
  rating: number;
  comment: string | null;
  /** «Marta P.», or «Comprador». */
  author: string;
  reply: string | null;
  edited: boolean;
  created_at: string;
};
export type ReviewsPage = {
  summary: Rating | null;
  reviews: PublicReview[];
  count: number;
  limit: number;
  offset: number;
};
export type OwnReview = {
  id: string;
  rating: number;
  comment: string | null;
  anonymous: boolean;
  reply: string | null;
  hidden: boolean;
  hidden_reason: string | null;
  editable_until: string;
};
export type ReviewTarget = {
  reference: "product" | "seller";
  id: string;
  name: string;
  review: OwnReview | null;
};
/** `signature` is how the review would be signed with the buyer's name. */
export type OrderReviews = { delivered: boolean; signature: string; targets: ReviewTarget[] };

export const MAX_COMMENT = 1000;
const base = "/store/agestyles/reviews";

export function listReviews(
  client: StoreClient,
  of: { product_id: string } | { seller_id: string },
  { offset = 0, limit = 5 } = {},
) {
  return client.fetch<ReviewsPage>(base, { query: { ...of, offset, limit } });
}

export function getOrderReviews(client: StoreClient, orderId: string) {
  return client.fetch<OrderReviews>(`${base}/orders/${encodeURIComponent(orderId)}`);
}

export function saveReview(
  client: StoreClient,
  body: {
    order_id: string;
    reference: ReviewTarget["reference"];
    reference_id: string;
    rating: number;
    comment: string;
    anonymous: boolean;
  },
) {
  return client.fetch<{ review: OwnReview }>(base, { method: "POST", body });
}

/** «4,5»; whole averages without decimals. */
export const ratingNumber = (value: number) =>
  value.toLocaleString("es-ES", { maximumFractionDigits: 1 });

/** What a screen reader says of the stars: «4,5 de 5, 12 opiniones». */
export const ratingLabel = ({ average, count }: Rating) =>
  `${ratingNumber(average)} de 5, ${count} ${count === 1 ? "opinión" : "opiniones"}`;
