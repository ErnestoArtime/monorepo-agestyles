import type { Receive } from "./pickup";
import type { AddressFields } from "./addresses";

/** What was being written in the delivery step, on this device and only for that cart (AG-255). */
export type DeliveryDraft = {
  cartId: string;
  email: string;
  address: AddressFields;
  wanted: Wanted;
  note: string;
};
/** The way chosen for every store, and the ones changed for a single store. */
export type Wanted = { all: Receive; byStore: Record<string, Receive> };

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
const KEY = "agestyles:delivery-draft";

/** Storage problems only lose the draft. */
export function createDeliveryDrafts(storage: Storage) {
  return {
    async read(cartId: string): Promise<DeliveryDraft | null> {
      try {
        const draft = JSON.parse((await storage.getItem(KEY)) ?? "null") as DeliveryDraft | null;
        return draft?.cartId === cartId && draft.address && draft.wanted?.byStore ? draft : null;
      } catch {
        return null;
      }
    },
    save: (draft: DeliveryDraft) =>
      storage.setItem(KEY, JSON.stringify(draft)).catch(() => undefined),
    forget: () => storage.removeItem(KEY).catch(() => undefined),
  };
}
