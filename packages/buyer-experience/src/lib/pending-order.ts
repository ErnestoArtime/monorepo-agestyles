/**
 * Purchase whose outcome this device does not know yet. It is written before asking the server for
 * the order and removed once the answer is clear, so an order created while the connection dropped
 * (or while the app was closed) can still be shown to whoever bought it.
 */
export type PendingOrder = { cartId: string; customerId: string | null };

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

const KEY = "agestyles:pending-order";

function parse(raw: string | null): PendingOrder | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingOrder> | null;
    return typeof value?.cartId === "string" &&
      /^cart_[a-z0-9]+$/i.test(value.cartId) &&
      (value.customerId === null || typeof value.customerId === "string")
      ? { cartId: value.cartId, customerId: value.customerId }
      : null;
  } catch {
    return null;
  }
}

/** Storage problems never stop a purchase: without the note, only the later reminder is lost. */
export function createPendingOrders(storage: Storage) {
  let placing = false;
  const read = async () => parse(await storage.getItem(KEY).catch(() => null));
  return {
    read,
    save: (order: PendingOrder) =>
      storage.setItem(KEY, JSON.stringify(order)).catch(() => undefined),
    /** Leaves a newer purchase alone. */
    forget: async (cartId: string) => {
      if ((await read())?.cartId === cartId) await storage.removeItem(KEY).catch(() => undefined);
    },
    /** While the checkout is asking for the order, the reminder must not ask for it too. */
    setPlacing: (value: boolean) => {
      placing = value;
    },
    isPlacing: () => placing,
  };
}

type Group = {
  id: string;
  orders: { display_id?: number | null; seller?: { id: string } | null }[];
};

/**
 * The order group of a pending purchase, or null when there is nothing to tell. The cart is only
 * completed again when the server says it already was: this must never place an order by itself.
 */
export async function findPendingOrder(
  pending: ReturnType<typeof createPendingOrders>,
  customerId: string | null,
  server: {
    isCompleted: (cartId: string) => Promise<boolean>;
    complete: (cartId: string) => Promise<Group | null>;
  },
): Promise<{ cartId: string; group: Group } | null> {
  if (pending.isPlacing()) return null;
  const order = await pending.read();
  if (!order || order.customerId !== customerId) return null;
  try {
    if (!(await server.isCompleted(order.cartId)) || pending.isPlacing()) return null;
    const group = await server.complete(order.cartId);
    if (!group || pending.isPlacing()) return null;
    await pending.forget(order.cartId);
    return { cartId: order.cartId, group };
  } catch (cause) {
    // Only a cart that no longer exists settles it; anything else is tried again later.
    if ([404, 410].includes((cause as { status?: number } | null)?.status ?? 0)) {
      await pending.forget(order.cartId);
    }
    return null;
  }
}
