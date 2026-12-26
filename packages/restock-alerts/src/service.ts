import { MedusaError, MedusaService } from "@medusajs/framework/utils";
import RestockRequest from "./models/restock-request";
import RestockWatch from "./models/restock-watch";
import { MAX_PENDING_PER_CUSTOMER, type RestockRequestRecord } from "./rules";

type WatchRecord = { id: string; product_id: string };

const PAGE = 500;
const PENDING = { notified_at: null, canceled_at: null };

/**
 * Sold-out products kept on show and the customers waiting for them. Customer methods are scoped
 * by `customer_id`, which the route takes from the session, never from the request.
 */
class RestockAlertsService extends MedusaService({ RestockWatch, RestockRequest }) {
  async watchedProductIds(): Promise<string[]> {
    const ids: string[] = [];
    for (let skip = 0; ; skip += PAGE) {
      const rows = (await this.listRestockWatches(
        {},
        { take: PAGE, skip, order: { created_at: "ASC" } },
      )) as unknown as WatchRecord[];
      ids.push(...rows.map((row) => row.product_id));
      if (rows.length < PAGE) return ids;
    }
  }

  async isWatched(productId: string): Promise<boolean> {
    const rows = await this.listRestockWatches({ product_id: productId }, { take: 1 });
    return rows.length > 0;
  }

  /** Idempotent. Turning it off keeps the waiting customers: they are still told. */
  async setWatched(productId: string, enabled: boolean, userId: string | null): Promise<void> {
    const rows = (await this.listRestockWatches(
      { product_id: productId },
      { take: 1 },
    )) as unknown as WatchRecord[];
    if (!enabled) {
      if (rows.length) await this.deleteRestockWatches(rows.map((row) => row.id));
      return;
    }
    if (rows.length) return;
    try {
      await this.createRestockWatches({ product_id: productId, created_by: userId });
    } catch (error) {
      // Two clicks at once: the unique index let one through.
      if (!(await this.isWatched(productId))) throw error;
    }
  }

  async pendingOf(customerId: string): Promise<RestockRequestRecord[]> {
    return (await this.listRestockRequests(
      { customer_id: customerId, ...PENDING },
      { take: MAX_PENDING_PER_CUSTOMER, order: { created_at: "DESC" } },
    )) as unknown as RestockRequestRecord[];
  }

  /** Idempotent: asking twice for the same option keeps one request. */
  async request(customerId: string, productId: string, variantId: string): Promise<void> {
    const pending = await this.pendingOf(customerId);
    if (pending.some((row) => row.variant_id === variantId)) return;
    if (pending.length >= MAX_PENDING_PER_CUSTOMER) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Puedes esperar como máximo ${MAX_PENDING_PER_CUSTOMER} productos a la vez.`,
      );
    }
    try {
      await this.createRestockRequests({
        customer_id: customerId,
        product_id: productId,
        variant_id: variantId,
      });
    } catch (error) {
      const again = await this.pendingOf(customerId);
      if (!again.some((row) => row.variant_id === variantId)) throw error;
    }
  }

  async cancel(customerId: string, variantId: string): Promise<boolean> {
    const row = (await this.pendingOf(customerId)).find((item) => item.variant_id === variantId);
    if (!row) return false;
    await this.updateRestockRequests({ id: row.id, canceled_at: new Date() });
    return true;
  }

  async markNotified(requestId: string): Promise<void> {
    await this.updateRestockRequests({ id: requestId, notified_at: new Date() });
  }

  private async allRequests(filters: Record<string, unknown>): Promise<RestockRequestRecord[]> {
    const all: RestockRequestRecord[] = [];
    for (let skip = 0; ; skip += PAGE) {
      const rows = (await this.listRestockRequests(filters, {
        take: PAGE,
        skip,
        order: { created_at: "ASC", id: "ASC" },
      })) as unknown as RestockRequestRecord[];
      all.push(...rows);
      if (rows.length < PAGE) return all;
    }
  }

  pendingRequests(): Promise<RestockRequestRecord[]> {
    return this.allRequests({ ...PENDING });
  }

  everyRequest(): Promise<RestockRequestRecord[]> {
    return this.allRequests({});
  }
}

export default RestockAlertsService;
