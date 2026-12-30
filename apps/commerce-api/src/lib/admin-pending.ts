import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { catalogRequests } from "./catalog-requests";
import { listPendingPayments } from "./plan-billing";
import { listStorePlans } from "./plans";
import { listSubdomainRequests } from "./store-subdomain";

type Sql = { raw(sql: string): Promise<{ rows: Record<string, number>[] }> };

export const PENDING_QUEUES = [
  "stores",
  "payments",
  "products",
  "categories",
  "catalogs",
  "reviews",
  "subdomains",
  "plan_payments",
  "plans_expired",
] as const;
export type PendingQueue = (typeof PENDING_QUEUES)[number];

/**
 * How many things wait for the administration in each queue (AG-254). One that cannot be counted is
 * null, so the others still show and nobody reads it as «nothing to do».
 */
export async function pendingQueues(scope: MedusaContainer) {
  const count = (sql: string) => async () =>
    (
      await (scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql).raw(
        `select count(*)::int as count ${sql}`,
      )
    ).rows[0]?.count ?? 0;
  const sources: Record<PendingQueue, () => Promise<number>> = {
    // One sent back for changes (AG-253) waits for its owner, not for the administration.
    stores: count(`from seller s where s.status = 'pending_approval' and s.deleted_at is null
      and not exists (select 1 from agestyles_store_application a
        where a.seller_id = s.id and a.rejected_at is not null and a.deleted_at is null)`),
    payments: count(
      "from agestyles_manual_payment where status = 'pending' and deleted_at is null",
    ),
    // A new product waits by itself; a change to one already on sale, as a request.
    products: count(`from product p where p.deleted_at is null and (p.status = 'proposed'
      or exists (select 1 from product_change c
        where c.product_id = p.id and c.status = 'pending' and c.deleted_at is null))`),
    categories: count(
      "from agestyles_category_request where status = 'pending' and deleted_at is null",
    ),
    catalogs: () => catalogRequests(scope).countWaiting(),
    reviews: count(`from agestyles_review_detail d join review r on r.id = d.review_id
      where d.deleted_at is null and r.deleted_at is null and d.reported_at is not null
        and (d.moderated_at is null or d.moderated_at < d.reported_at)`),
    subdomains: async () =>
      (await listSubdomainRequests(scope, null)).requests.filter(
        ({ status }) => status === "pending",
      ).length,
    plan_payments: async () => (await listPendingPayments(scope)).length,
    plans_expired: async () =>
      (await listStorePlans(scope)).stores.filter(
        ({ status, access }) => status === "open" && access.expired,
      ).length,
  };
  const entries = await Promise.all(
    PENDING_QUEUES.map(async (queue) => [
      queue,
      await sources[queue]().catch((error: Error) => {
        console.error(`[admin-pending] ${queue}:`, error.message);
        return null;
      }),
    ]),
  );
  return Object.fromEntries(entries) as Record<PendingQueue, number | null>;
}
