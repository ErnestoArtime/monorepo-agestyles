import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  createReviewWorkflow,
  respondReviewWorkflow,
  updateReviewWorkflow,
} from "@mercurjs/core/workflows";
import { AGESTYLES_REVIEW_DETAILS_MODULE } from "../modules/review-details";
import type ReviewDetailsService from "../modules/review-details/service";
import type { Sql } from "./account-deletion";
import {
  notifyAdmins,
  notifyCustomer,
  notifySafely,
  notifySellerMembers,
  queryGraph,
} from "./notifications";
import { customerTracking } from "./order-tracking";
import {
  canReport,
  editableUntil,
  MAX_COMMENT,
  openReport,
  parseReview,
  parseText,
  publicName,
} from "./review-rules";

/**
 * AG-224: reviews of delivered orders, on Mercur's own review module. Every change goes through
 * its workflows; lists and averages are read with SQL because its service counts the hidden ones
 * and cannot sort or page by what a store or the administration has pending.
 */
type Row = {
  id: string;
  reference: "product" | "seller";
  rating: number;
  customer_note: string | null;
  seller_note: string | null;
  status: "pending" | "published" | "rejected";
  created_at: Date;
  first_name: string | null;
  last_name: string | null;
  customer_id: string | null;
  anonymous: boolean | null;
  edited_at: Date | null;
  reported_at: Date | null;
  report_reason: string | null;
  moderated_at: Date | null;
  moderation_reason: string | null;
  order_id: string;
  order_number: number | null;
  seller_id: string | null;
  seller_name: string | null;
  product_id: string | null;
  product_title: string | null;
  total: number;
};
export type Rating = { average: number; count: number };
type Page = { limit: number; offset: number };

const database = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;
const details = (scope: MedusaContainer) =>
  scope.resolve<ReviewDetailsService>(AGESTYLES_REVIEW_DETAILS_MODULE);
const locked = <T>(scope: MedusaContainer, key: string, run: () => Promise<T>) =>
  scope.resolve(Modules.LOCKING).execute(`agestyles-review:${key}`, run, { timeout: 15 });

function refuse(message: string): never {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
}
function missing(message: string): never {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, message);
}

const OPEN_REPORT = `(d.reported_at is not null
  and (d.moderated_at is null or d.moderated_at < d.reported_at))`;

async function readRows(
  scope: MedusaContainer,
  where: string,
  bindings: Record<string, unknown>,
  { first, limit = 200, offset = 0 }: { first?: string } & Partial<Page> = {},
): Promise<Row[]> {
  const { rows } = await database(scope).raw(
    `select r.id, r.reference, r.rating, r.customer_note, r.seller_note, r.status, r.created_at,
      c.id as customer_id, c.first_name, c.last_name,
      d.anonymous, d.edited_at, d.reported_at, d.report_reason, d.moderated_at, d.moderation_reason,
      ol.order_id, o.display_id as order_number, os.seller_id, s.name as seller_name,
      pl.product_id, p.title as product_title, cast(count(*) over () as int) as total
    from review r
      join order_order_review_review ol on ol.review_id = r.id and ol.deleted_at is null
      left join "order" o on o.id = ol.order_id
      left join order_order_seller_seller os on os.order_id = ol.order_id and os.deleted_at is null
      left join seller s on s.id = os.seller_id
      left join customer_customer_review_review cl on cl.review_id = r.id and cl.deleted_at is null
      left join customer c on c.id = cl.customer_id
      left join product_product_review_review pl on pl.review_id = r.id and pl.deleted_at is null
      left join product p on p.id = pl.product_id
      left join agestyles_review_detail d on d.review_id = r.id and d.deleted_at is null
    where r.deleted_at is null and ${where}
    order by ${first ? `${first} desc, ` : ""}r.created_at desc, r.id
    limit :limit offset :offset`,
    { ...bindings, limit, offset },
  );
  return rows as Row[];
}

/** Averages without the hidden ones: of every product, or of one product or store. */
export async function readRatings(
  scope: MedusaContainer,
  reference: "product" | "seller",
  id?: string,
): Promise<Map<string, Rating>> {
  const link = `${reference}_${reference}_review_review`;
  const column = `l.${reference}_id`;
  const { rows } = await database(scope).raw(
    `select ${column} as id, cast(round(avg(r.rating), 1) as float) as average,
      cast(count(*) as int) as count
    from review r join ${link} l on l.review_id = r.id and l.deleted_at is null
    where r.deleted_at is null and r.status = 'published' and r.reference = '${reference}'
      ${id ? `and ${column} = :id` : ""}
    group by ${column}`,
    id ? { id } : {},
  );
  return new Map(rows.map(({ id: key, average, count }) => [key as string, { average, count }]));
}

/** What anybody can read: never the order, the email or the last name. */
const publicReview = (row: Row) => ({
  id: row.id,
  rating: row.rating,
  comment: row.customer_note,
  author: publicName(row.first_name, row.last_name, row.anonymous),
  reply: row.seller_note,
  edited: Boolean(row.edited_at),
  created_at: row.created_at,
});

export async function publicReviews(
  scope: MedusaContainer,
  reference: "product" | "seller",
  id: string,
  page: Page,
) {
  const column = reference === "product" ? "pl.product_id" : "os.seller_id";
  const [rows, ratings] = await Promise.all([
    readRows(
      scope,
      `r.status = 'published' and r.reference = '${reference}' and ${column} = :id`,
      { id },
      page,
    ),
    readRatings(scope, reference, id),
  ]);
  const summary = ratings.get(id) ?? null;
  return { summary, reviews: rows.map(publicReview), count: summary?.count ?? 0, ...page };
}

// The buyer ---------------------------------------------------------------------------------

/** What an order lets its buyer review, with what was already written. */
async function readOrder(scope: MedusaContainer, customerId: string, orderId: string) {
  const query = queryGraph(scope);
  const [[tracked], { data }, rows, { data: customers }] = await Promise.all([
    customerTracking(scope, customerId, orderId),
    query.graph({
      entity: "order",
      fields: [
        "id",
        "items.product_id",
        "items.product_title",
        "items.title",
        "seller.id",
        "seller.name",
      ],
      filters: { id: orderId, customer_id: customerId, is_draft_order: false },
    }),
    readRows(scope, "ol.order_id = :orderId and cl.customer_id = :customerId", {
      orderId,
      customerId,
    }),
    query.graph({
      entity: "customer",
      fields: ["first_name", "last_name"],
      filters: { id: customerId },
    }),
  ]);
  const order = data[0] as
    | {
        seller?: { id: string; name?: string | null } | null;
        items?: { product_id?: string | null; product_title?: string | null; title: string }[];
      }
    | undefined;
  if (!tracked || !order) missing("Pedido no encontrado.");
  const targets: { reference: "product" | "seller"; id: string; name: string }[] = [];
  for (const item of order.items ?? [])
    if (item.product_id && !targets.some(({ id }) => id === item.product_id))
      targets.push({
        reference: "product",
        id: item.product_id,
        name: item.product_title || item.title,
      });
  if (order.seller)
    targets.push({
      reference: "seller",
      id: order.seller.id,
      name: order.seller.name?.trim() || "Tienda",
    });
  const customer = customers[0] as { first_name?: string; last_name?: string } | undefined;
  return {
    delivered: tracked.tracking.status === "delivered",
    signature: publicName(customer?.first_name, customer?.last_name),
    targets: targets.map((target) => ({
      ...target,
      row: rows.find(
        (row) =>
          row.reference === target.reference &&
          (row.reference === "product" ? row.product_id : row.seller_id) === target.id,
      ),
    })),
  };
}

const ownReview = (row: Row) => ({
  id: row.id,
  rating: row.rating,
  comment: row.customer_note,
  anonymous: Boolean(row.anonymous),
  reply: row.seller_note,
  hidden: row.status === "rejected",
  hidden_reason: row.status === "rejected" ? row.moderation_reason : null,
  editable_until: editableUntil(row.created_at),
});

export async function orderReviews(scope: MedusaContainer, customerId: string, orderId: string) {
  const { delivered, signature, targets } = await readOrder(scope, customerId, orderId);
  return {
    delivered,
    signature,
    targets: targets.map(({ row, ...target }) => ({
      ...target,
      // One left half saved is offered again as if it did not exist: saving it finishes it.
      review: row && row.status !== "pending" ? ownReview(row) : null,
    })),
  };
}

/** Writes or changes one review. Sending the same one twice leaves one, with the last text. */
export async function saveReview(scope: MedusaContainer, customerId: string, body: unknown) {
  const input = parseReview(body);
  const change = { rating: input.rating, customer_note: input.comment };
  const { target, isNew, reviewId } = await locked(scope, input.order_id, async () => {
    const { delivered, targets } = await readOrder(scope, customerId, input.order_id);
    const target = targets.find(
      ({ reference, id }) => reference === input.reference && id === input.reference_id,
    );
    if (!target) missing("Eso no está en tu pedido.");
    if (!delivered) refuse("Podrás opinar cuando el pedido esté entregado.");
    const { row } = target;
    if (row && row.status !== "pending") {
      if (editableUntil(row.created_at) < new Date())
        refuse("Ya no puedes cambiar esta opinión: han pasado más de 30 días.");
      const changed = row.rating !== input.rating || row.customer_note !== input.comment;
      await details(scope).save(row.id, {
        anonymous: input.anonymous,
        ...(changed ? { edited_at: new Date() } : {}),
      });
      if (changed) await updateReviewWorkflow(scope).run({ input: { id: row.id, ...change } });
      return { target, isNew: false, reviewId: row.id };
    }
    // Published last: until it is known how it is signed, nobody sees it.
    const reviewId =
      row?.id ??
      (
        await createReviewWorkflow(scope).run({
          input: {
            order_id: input.order_id,
            customer_id: customerId,
            reference: input.reference,
            reference_id: input.reference_id,
            ...change,
          },
        })
      ).result.id;
    await details(scope).save(reviewId, { anonymous: input.anonymous });
    await updateReviewWorkflow(scope).run({
      input: { id: reviewId, ...change, status: "published" },
    });
    return { target, isNew: true, reviewId };
  });
  const [row] = await readRows(scope, "r.id = :reviewId", { reviewId });
  if (isNew && row?.seller_id)
    await notifySafely("seller_review_received", () =>
      notifySellerMembers(scope, {
        event_code: "seller_review_received",
        seller_id: row.seller_id!,
        params: {
          rating: input.rating,
          product: input.reference === "product" ? target.name : null,
        },
        key: ["seller_review_received", reviewId],
      }),
    );
  return ownReview(row!);
}

// The store ---------------------------------------------------------------------------------

const TO_ANSWER = "(r.status = 'published' and r.seller_note is null)";

/** A store never sees who wrote an unsigned review, nor which order it comes from. */
const storeReview = (row: Row) => ({
  ...publicReview(row),
  reference: row.reference,
  product_title: row.product_title,
  hidden: row.status === "rejected",
  moderation_reason: row.moderation_reason,
  reported: openReport(row),
  report_reason: row.report_reason,
  can_report: row.status === "published" && canReport(row),
});

export async function storeReviews(scope: MedusaContainer, sellerId: string, page: Page) {
  const [rows, ratings, { rows: pending }] = await Promise.all([
    readRows(
      scope,
      "r.status <> 'pending' and os.seller_id = :sellerId",
      { sellerId },
      { ...page, first: TO_ANSWER },
    ),
    readRatings(scope, "seller", sellerId),
    database(scope).raw(
      `select cast(count(*) as int) as count from review r
        join order_order_review_review ol on ol.review_id = r.id and ol.deleted_at is null
        join order_order_seller_seller os on os.order_id = ol.order_id and os.deleted_at is null
      where r.deleted_at is null and os.seller_id = :sellerId and ${TO_ANSWER}`,
      { sellerId },
    ),
  ]);
  return {
    summary: ratings.get(sellerId) ?? null,
    to_answer: pending[0]?.count ?? 0,
    reviews: rows.map(storeReview),
    count: rows[0]?.total ?? 0,
    ...page,
  };
}

/** The store's own review, or «not found» for another store's: it never learns it exists. */
async function findForStore(scope: MedusaContainer, sellerId: string, id: string) {
  const [row] = await readRows(
    scope,
    "r.id = :id and os.seller_id = :sellerId and r.status <> 'pending'",
    { id, sellerId },
  );
  if (!row) missing("Opinión no encontrada.");
  if (row.status === "rejected") refuse("AgeStyles ha ocultado esta opinión.");
  return row;
}

export async function replyToReview(
  scope: MedusaContainer,
  sellerId: string,
  id: string,
  body: unknown,
) {
  const reply = parseText((body as { reply?: unknown } | null)?.reply, {
    min: 1,
    max: MAX_COMMENT,
    missing: "Escribe la respuesta.",
  });
  const before = await locked(scope, id, async () => {
    const row = await findForStore(scope, sellerId, id);
    const run = row.seller_note ? updateReviewWorkflow(scope) : respondReviewWorkflow(scope);
    await run.run({ input: { id, seller_note: reply } });
    return row;
  });
  // The dedupe key keeps it to one notice, however many times the answer is corrected.
  if (!before.seller_note && before.customer_id)
    await notifySafely("review_replied", () =>
      notifyCustomer(scope, {
        event_code: "review_replied",
        customer_id: before.customer_id!,
        params: { store: before.seller_name, order_id: before.order_id },
        key: ["review_replied", id],
      }),
    );
  return storeReview((await readRows(scope, "r.id = :id", { id }))[0]!);
}

export async function reportReview(
  scope: MedusaContainer,
  sellerId: string,
  id: string,
  body: unknown,
) {
  const reason = parseText((body as { reason?: unknown } | null)?.reason, {
    min: 3,
    max: 500,
    missing: "Explica por qué la denuncias.",
  });
  const reported = await locked(scope, id, async () => {
    const row = await findForStore(scope, sellerId, id);
    if (openReport(row)) return null;
    if (!canReport(row)) refuse("AgeStyles ya revisó tu denuncia y decidió mantener la opinión.");
    const at = new Date();
    await details(scope).save(id, { reported_at: at, report_reason: reason });
    return { at, store: row.seller_name };
  });
  if (reported)
    await notifySafely("admin_review_reported", () =>
      notifyAdmins(scope, {
        event_code: "admin_review_reported",
        params: { store: reported.store },
        key: ["admin_review_reported", id, reported.at.toISOString()],
      }),
    );
  return storeReview((await readRows(scope, "r.id = :id", { id }))[0]!);
}

// The administration ------------------------------------------------------------------------

const adminReview = (row: Row) => ({
  ...storeReview(row),
  seller_name: row.seller_name,
  order_number: row.order_number,
  reported_at: row.reported_at,
  moderated_at: row.moderated_at,
});

const ADMIN_FILTERS: Record<string, string> = {
  reported: `and ${OPEN_REPORT}`,
  hidden: "and r.status = 'rejected'",
};

export async function adminReviews(scope: MedusaContainer, filter: unknown, page: Page) {
  const rows = await readRows(
    scope,
    `r.status <> 'pending' ${(typeof filter === "string" && ADMIN_FILTERS[filter]) || ""}`,
    {},
    { ...page, first: OPEN_REPORT },
  );
  return { reviews: rows.map(adminReview), count: rows[0]?.total ?? 0, ...page };
}

/** Hides a review or shows it (again). Either decision closes the store's report. */
export async function moderateReview(
  scope: MedusaContainer,
  adminId: string,
  id: string,
  body: unknown,
) {
  const { action, reason: raw } = (body ?? {}) as { action?: unknown; reason?: unknown };
  if (action !== "hide" && action !== "show")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige ocultar o mostrar la opinión.");
  const reason = parseText(raw, { min: 3, max: 500, missing: "Escribe el motivo." });
  await locked(scope, id, async () => {
    const [row] = await readRows(scope, "r.id = :id and r.status <> 'pending'", { id });
    if (!row) missing("Opinión no encontrada.");
    await updateReviewWorkflow(scope).run({
      input: { id, status: action === "hide" ? "rejected" : "published" },
    });
    await details(scope).save(id, {
      moderated_at: new Date(),
      moderated_by: adminId,
      moderation_reason: reason,
    });
  });
  return adminReview((await readRows(scope, "r.id = :id", { id }))[0]!);
}
