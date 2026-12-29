import AsyncStorage from "@react-native-async-storage/async-storage";
import type { BusinessOrder } from "./order-details";
import type { SaleCustomer } from "./customers";
import { parseSale, saleKey, salesOf, type QueuedSale, type SaleOwner } from "./sales-queue";

export type SaleOffer = {
  id: string;
  title?: string;
  thumbnail?: string | null;
  variant?: string;
  sku?: string;
  price?: number | null;
  available: Record<string, number>;
};

/** What the till needs to sell without connection, as the server gave it at `saved_at`. */
export type TillCopy = {
  saved_at: string;
  offers: SaleOffer[];
  locations: { id: string; name?: string }[];
  /** Only their code: the addresses of the team stay out of the phone. */
  agents: { id: string; code: string }[];
  currency: { rate: number; rounding: number } | null;
  /** To choose who buys (AG-252); absent in older copies. Forgotten with the session, like all. */
  customers?: SaleCustomer[];
};

const COPY = "agestyles.caja.copia.";
const SESSION = "agestyles.caja.sesion";
const ORDERS = "agestyles.pedidos.copia.";
const ordersKey = (owner: SaleOwner) => `${ORDERS}${owner.member_id}.${owner.seller_id}`;
const copyKey = (owner: SaleOwner) => `${COPY}${owner.member_id}.${owner.seller_id}`;

async function readJson<T>(key: string): Promise<T | null> {
  try {
    return JSON.parse((await AsyncStorage.getItem(key)) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** Sales kept on this phone by one person, in one store or in all of theirs. */
export async function listSales(member_id: string, seller_id?: string): Promise<QueuedSale[]> {
  const prefix = salesOf(member_id, seller_id);
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(prefix));
  if (!keys.length) return [];
  return (await AsyncStorage.multiGet(keys)).flatMap(
    ([, raw]) => parseSale(raw, { member_id, seller_id }) ?? [],
  );
}
export const saveSale = (sale: QueuedSale) =>
  AsyncStorage.setItem(saleKey(sale), JSON.stringify(sale));
export const removeSale = (sale: QueuedSale) => AsyncStorage.removeItem(saleKey(sale));

export const readCopy = (owner: SaleOwner) => readJson<TillCopy>(copyKey(owner));
export async function saveCopy(owner: SaleOwner, copy: TillCopy) {
  try {
    await AsyncStorage.setItem(
      copyKey(owner),
      // The photos do not load without connection.
      JSON.stringify({
        ...copy,
        offers: copy.offers.map(({ thumbnail: _photo, ...offer }) => offer),
      }),
    );
  } catch {
    // Storage full: the till keeps working with connection.
  }
}
export const removeCopy = (owner: SaleOwner) =>
  AsyncStorage.removeItem(copyKey(owner)).catch(() => undefined);

/** The orders still to be delivered, to read them without connection (AG-251). */
export type OrdersCopy = { saved_at: string; orders: BusinessOrder[] };
export const readOrdersCopy = (owner: SaleOwner) => readJson<OrdersCopy>(ordersKey(owner));
/** Goes up when the session ends, so what was still being read then is not written. */
let session = 0;
export async function saveOrdersCopy(owner: SaleOwner, read: () => Promise<BusinessOrder[]>) {
  const started = session;
  const orders = await read();
  if (started !== session) return;
  await AsyncStorage.setItem(
    ordersKey(owner),
    JSON.stringify({ saved_at: new Date().toISOString(), orders } satisfies OrdersCopy),
  ).catch(() => undefined);
}

/** The store that was open, to reach the till when the app starts without connection. */
export const saveOfflineSession = (session: object) =>
  AsyncStorage.setItem(SESSION, JSON.stringify(session)).catch(() => undefined);
export const readOfflineSession = <T>() => readJson<T>(SESSION);

/** When the session ends. The sales waiting to be sent stay. */
export async function forgetOffline() {
  session += 1;
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(
      (key) => key === SESSION || key.startsWith(COPY) || key.startsWith(ORDERS),
    );
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // Nothing to do.
  }
}
