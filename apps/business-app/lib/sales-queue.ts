import { isNetworkError } from "@agestyles/api-client/network";

/**
 * Sales made without connection (AG-226): what is kept on the phone and how it is sent later.
 * Pure rules; `offline-store.ts` does the storage and `context/sales-queue.tsx` the sending.
 */

/** Whose sale it is and in which store: it is never sent as another person nor to another store. */
export type SaleOwner = { member_id: string; seller_id: string };

export type QueuedSale = SaleOwner & {
  /** The same in every attempt, so the server records the sale once. */
  request_id: string;
  /** When it was charged, by the clock of this phone. */
  sold_at: string;
  location_id: string;
  payment_method: "cash" | "transfer";
  agent_id?: string;
  /** Who bought (AG-252): one of the list by its key, or a new one. Gone once it is sent. */
  customer?: { key: string } | { name: string; phone: string };
  /** `title` is only to recognise the sale here. */
  lines: { offer_id: string; title: string; quantity: number; unit_price: number }[];
  /** `review`: the server refused it and somebody has to correct or discard it. */
  status: "pending" | "review";
  reason?: string;
  /** Times the server broke with this sale. */
  failures?: number;
};

const SALES = "agestyles.caja.venta.";
/** One key per sale: two open tabs never overwrite each other's sales. */
export const salesOf = (member_id: string, seller_id?: string) =>
  `${SALES}${member_id}.${seller_id ? `${seller_id}.` : ""}`;
export const saleKey = (sale: SaleOwner & { request_id: string }) =>
  salesOf(sale.member_id, sale.seller_id) + sale.request_id;

/** A stored sale, or null when it is damaged or belongs to somebody else. */
export function parseSale(raw: string | null, owner: Partial<SaleOwner>): QueuedSale | null {
  try {
    const sale = JSON.parse(raw ?? "null") as QueuedSale | null;
    return sale?.request_id &&
      Array.isArray(sale.lines) &&
      (sale.status === "pending" || sale.status === "review") &&
      sale.member_id === owner.member_id &&
      (!owner.seller_id || sale.seller_id === owner.seller_id)
      ? sale
      : null;
  } catch {
    return null;
  }
}

export const inOrder = (sales: QueuedSale[]) =>
  [...sales].sort(
    (a, b) => a.sold_at.localeCompare(b.sold_at) || a.request_id.localeCompare(b.request_id),
  );

export const saleTotal = (sale: Pick<QueuedSale, "lines">) =>
  sale.lines.reduce((sum, line) => sum + line.quantity * line.unit_price, 0);

/** What the server receives. `sent_at` lets it work out the time even if this clock is wrong. */
export function saleBody(sale: QueuedSale, now: Date, note?: string) {
  return {
    request_id: sale.request_id,
    member_id: sale.member_id,
    sold_at: sale.sold_at,
    sent_at: now.toISOString(),
    agent_id: sale.agent_id,
    location_id: sale.location_id,
    payment_method: sale.payment_method,
    note,
    customer: sale.customer,
    lines: sale.lines.map(({ offer_id, quantity, unit_price }) => ({
      offer_id,
      quantity,
      unit_price,
    })),
  };
}

/** The server takes sales of the last 7 days. */
export const isTooOld = (sale: Pick<QueuedSale, "sold_at">, now: Date) =>
  now.getTime() - Date.parse(sale.sold_at) > 7 * 24 * 60 * 60 * 1000;

const MAX_FAILURES = 5;

/**
 * What to do with a sale that could not be sent. `later`: no connection, no session or a busy
 * server, nothing to do with this sale. `failed`: the server broke with it, which may pass.
 * `review`: refused, and repeating it would change nothing.
 */
export function outcomeOf(cause: unknown): "later" | "failed" | "review" {
  const status = Number((cause as { status?: unknown } | null)?.status) || 0;
  if (!status || isNetworkError(cause) || [401, 408, 429].includes(status) || status > 501)
    return "later";
  return status >= 500 || status === 409 ? "failed" : "review";
}

/**
 * Sends what is pending, oldest first and one at a time. A refused sale is set aside and the rest
 * goes on; anything else stops here so the order is kept. True when nothing was left to send.
 */
export async function sendPending({
  list,
  send,
  save,
  remove,
  stillOpen,
  explain,
}: {
  list: () => Promise<QueuedSale[]>;
  send: (sale: QueuedSale) => Promise<void>;
  save: (sale: QueuedSale) => Promise<void>;
  remove: (sale: QueuedSale) => Promise<void>;
  /** The same person is still in the same store. */
  stillOpen: () => boolean;
  explain: (cause: unknown) => string;
}): Promise<boolean> {
  const sent = new Set<string>();
  for (;;) {
    const next = inOrder(await list()).find(
      (sale) => sale.status === "pending" && !sent.has(sale.request_id),
    );
    if (!next) return true;
    if (!stillOpen()) return false;
    try {
      await send(next);
    } catch (cause) {
      const outcome = outcomeOf(cause);
      if (outcome === "later") return false;
      const failures = (next.failures ?? 0) + 1;
      if (outcome === "failed" && failures < MAX_FAILURES) {
        await save({ ...next, failures });
        return false;
      }
      await save({ ...next, status: "review", reason: explain(cause), failures: 0 });
      continue;
    }
    sent.add(next.request_id);
    await remove(next);
  }
}

/** What is left on the shelf once these sales are taken into account. */
export function withoutSold<T extends { id: string; available: Record<string, number> }>(
  offers: T[],
  sales: Pick<QueuedSale, "location_id" | "lines">[],
): T[] {
  if (!sales.length) return offers;
  return offers.map((offer) => {
    const available = { ...offer.available };
    for (const { location_id, lines } of sales)
      for (const line of lines)
        if (line.offer_id === offer.id && location_id in available)
          available[location_id] = Math.max(0, available[location_id] - line.quantity);
    return { ...offer, available };
  });
}

/** «Precios de hoy, 10:32»: how old the copy kept on this phone is. */
export function pricesDate(savedAt: string, now = new Date()) {
  const saved = new Date(savedAt);
  const time = saved.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day =
    saved.toDateString() === now.toDateString()
      ? "de hoy"
      : saved.toDateString() === yesterday.toDateString()
        ? "de ayer"
        : `del ${saved.toLocaleDateString("es-ES", { day: "numeric", month: "short" })}`;
  return `Precios ${day}, ${time}`;
}

export const countSales = (count: number) => `${count} ${count === 1 ? "venta" : "ventas"}`;
