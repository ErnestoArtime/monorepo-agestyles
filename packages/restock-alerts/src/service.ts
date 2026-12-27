import { MedusaError, MedusaService } from "@medusajs/framework/utils";
import RestockRequest from "./models/restock-request";
import RestockWatch from "./models/restock-watch";
import { MAX_PENDING_PER_CUSTOMER, type RestockRequestRecord } from "./rules";

type WatchRecord = { id: string; product_id: string; seller_id: string | null };

const PAGE = 500;
const PENDING = { notified_at: null, canceled_at: null };

/**
 * Sold-out products kept on show and the customers waiting for them. Customer methods are scoped
 * by `customer_id`, which the route takes from the session, never from the request.
 */
class RestockAlertsService extends MedusaService({ RestockWatch, RestockRequest }) {
  private async watches(filters: Record<string, unknown>): Promise<WatchRecord[]> {
    const all: WatchRecord[] = [];
    for (let skip = 0; ; skip += PAGE) {
      const rows = (await this.listRestockWatches(filters, {
        take: PAGE,
        skip,
        order: { created_at: "ASC", id: "ASC" },
      })) as unknown as WatchRecord[];
      all.push(...rows);
      if (rows.length < PAGE) return all;
    }
  }

  /** Null represents a legacy marketplace-wide choice. */
  async watchScopes(productId?: string): Promise<Map<string, Set<string | null>>> {
    const scopes = new Map<string, Set<string | null>>();
    for (const row of await this.watches(productId ? { product_id: productId } : {})) {
      const sellers = scopes.get(row.product_id) ?? new Set<string | null>();
      sellers.add(row.seller_id);
      scopes.set(row.product_id, sellers);
    }
    return scopes;
  }

  /** Every product some store keeps on show; with a store, only the ones that count for it. */
  async watchedProductIds(sellerId?: string): Promise<string[]> {
    const rows = (await this.watches({})).filter(
      (row) => !sellerId || row.seller_id === sellerId || row.seller_id === null,
    );
    return [...new Set(rows.map((row) => row.product_id))];
  }

  async isWatched(productId: string): Promise<boolean> {
    const rows = await this.listRestockWatches({ product_id: productId }, { take: 1 });
    return rows.length > 0;
  }

  /**
   * The choice of one store. Idempotent. Turning it off keeps the waiting customers (they are
   * still told) and also drops the choice the administration had made before AG-184.
   */
  async setWatched(
    sellerId: string,
    productId: string,
    enabled: boolean,
    memberId: string | null,
  ): Promise<void> {
    const rows = (await this.watches({ product_id: productId })).filter(
      (row) => row.seller_id === sellerId || row.seller_id === null,
    );
    if (!enabled) {
      if (rows.length) await this.deleteRestockWatches(rows.map((row) => row.id));
      return;
    }
    if (rows.length) return;
    try {
      await this.createRestockWatches({
        product_id: productId,
        seller_id: sellerId,
        created_by: memberId,
      });
    } catch (error) {
      // Two clicks at once: the unique index let one through.
      const saved = await this.watches({ product_id: productId, seller_id: sellerId });
      if (!saved.length) throw error;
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
