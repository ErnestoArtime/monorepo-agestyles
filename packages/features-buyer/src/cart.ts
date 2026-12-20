import {
  addOffer,
  createCart,
  deleteCartLineItem,
  retrieveCart,
  transferCart,
  updateCartLineItem,
  updateCartRegion,
} from "@agestyles/api-client/store";
import type { HttpTypes } from "@medusajs/types";
import type { StoreClient } from "@agestyles/api-client/store";

export interface BuyerCartStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export function createBuyerCartFeature(
  client: StoreClient,
  storage: BuyerCartStorage,
  storageKey = "cart_id",
) {
  async function restore(): Promise<HttpTypes.StoreCart | null> {
    const saved = await storage.getItem(storageKey);
    if (!saved) return null;
    try {
      const { cart } = await retrieveCart(client, saved);
      if (!cart.completed_at) return cart;
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      if (status !== 404 && status !== 410) throw error;
    }
    // A delayed response must not erase a newer cart.
    if ((await storage.getItem(storageKey)) !== saved)
      throw new Error("El carrito ha cambiado. Vuelve a intentarlo.");
    await storage.removeItem(storageKey);
    return null;
  }

  async function loadOrCreate(regionId: string): Promise<HttpTypes.StoreCart> {
    const current = await restore();
    if (current) return current;

    const { cart } = await createCart(client, regionId);
    await storage.setItem(storageKey, cart.id);
    return cart;
  }

  async function clear(regionId?: string): Promise<HttpTypes.StoreCart | null> {
    await storage.removeItem(storageKey);
    if (!regionId) return null;
    const { cart } = await createCart(client, regionId);
    await storage.setItem(storageKey, cart.id);
    return cart;
  }

  return {
    restore,
    loadOrCreate,
    updateRegion: async (cartId: string, regionId: string) =>
      (await updateCartRegion(client, cartId, regionId)).cart,
    addOffer: async (cartId: string, offerId: string, quantity: number) =>
      (await addOffer(client, cartId, offerId, quantity)).cart,
    updateItemQuantity: async (cartId: string, itemId: string, quantity: number) =>
      (await updateCartLineItem(client, cartId, itemId, quantity)).cart,
    removeItem: async (cartId: string, itemId: string) =>
      (await deleteCartLineItem(client, cartId, itemId)).parent ?? null,
    refresh: async (cartId: string) => (await retrieveCart(client, cartId)).cart,
    transfer: async (cartId: string) => {
      const { cart } = await transferCart(client, cartId);
      await storage.setItem(storageKey, cart.id);
      return cart;
    },
    clear,
  };
}
