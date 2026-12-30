import { MedusaError, MedusaService } from "@medusajs/framework/utils";
import RestockRequest from "./models/restock-request";
import RestockWatch from "./models/restock-watch";
import { MAX_PENDING_PER_CUSTOMER, type RestockRequestRecord, type WatchMode } from "./rules";

type WatchRecord = {
  id: string;
  product_id: string;
  seller_id: string | null;
  mode: WatchMode;
};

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

  /** The products kept in the lists. Null represents a legacy marketplace-wide choice. */
  async watchScopes(): Promise<Map<string, Set<string | null>>> {
    const scopes = new Map<string, Set<string | null>>();
    for (const row of await this.watches({ mode: "shown" })) {
      const sellers = scopes.get(row.product_id) ?? new Set<string | null>();
      sellers.add(row.seller_id);
      scopes.set(row.product_id, sellers);
    }
    return scopes;
  }

  /** What was chosen for these products, by any store and by the administration (null). */
  choicesOf(productIds: string[]): Promise<WatchRecord[]> {
    return productIds.length ? this.watches({ product_id: productIds }) : Promise.resolve([]);
  }

  /**
   * The choice of one store. Idempotent. Turning it off keeps the waiting customers (they are
   * still told) and also drops the choice the administration had made before AG-184.
   */
  async setWatched(
    sellerId: string,
    productId: string,
    mode: WatchMode,
    memberId: string | null,
  ): Promise<void> {
    const rows = await this.watches({ product_id: productId });
    const legacy = rows.filter((row) => row.seller_id === null);
    if (legacy.length && mode !== "shown")
      await this.deleteRestockWatches(legacy.map((row) => row.id));
    const own = rows.find((row) => row.seller_id === sellerId);
    if (own) {
      if (own.mode !== mode) await this.updateRestockWatches({ id: own.id, mode });
      return;
    }
    try {
      await this.createRestockWatches({
        product_id: productId,
        seller_id: sellerId,
        created_by: memberId,
        mode,
      });
    } catch (error) {
      // Two clicks at once: the unique index let one through.
      const [saved] = await this.watches({ product_id: productId, seller_id: sellerId });
      if (!saved) throw error;
      if (saved.mode !== mode) await this.updateRestockWatches({ id: saved.id, mode });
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
