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
      if (!cart.completed_at) {
        if ((await storage.getItem(storageKey)) !== saved)
          throw new Error("El carrito ha cambiado. Vuelve a intentarlo.");
        return cart;
      }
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

  // Mount, sign-in and the first tap on Add can all request a cart before storage is ready.
  let loading: Promise<HttpTypes.StoreCart> | null = null;
  let clearing: Promise<HttpTypes.StoreCart | null> | null = null;
  function loadOrCreate(regionId: string): Promise<HttpTypes.StoreCart> {
    if (clearing) return clearing.then((cart) => cart ?? loadOrCreate(regionId));
    loading ??= load(regionId).finally(() => {
      loading = null;
    });
    return loading;
  }

  async function load(regionId: string): Promise<HttpTypes.StoreCart> {
    const current = await restore();
    if (current) return current;

    const { cart } = await createCart(client, regionId);
    await storage.setItem(storageKey, cart.id);
    return cart;
  }

  function clear(regionId?: string): Promise<HttpTypes.StoreCart | null> {
    clearing ??= replace(regionId).finally(() => {
      clearing = null;
    });
    return clearing;
  }

  async function replace(regionId?: string): Promise<HttpTypes.StoreCart | null> {
    // A late creation must not overwrite the replacement cart.
    await loading?.catch(() => undefined);
    await storage.removeItem(storageKey);
    if (!regionId) return null;
    const { cart } = await createCart(client, regionId);
    await storage.setItem(storageKey, cart.id);
    return cart;
  }

  // Coalesce only identical taps while their request is still in flight.
  const adding = new Map<string, Promise<HttpTypes.StoreCart>>();
  function addOnce(cartId: string, offerId: string, quantity: number) {
    const key = JSON.stringify([cartId, offerId, quantity]);
    const pending = adding.get(key);
    if (pending) return pending;
    const request = addOffer(client, cartId, offerId, quantity)
      .then(({ cart }) => cart)
      .finally(() => adding.delete(key));
    adding.set(key, request);
    return request;
  }

  return {
    restore,
    loadOrCreate,
    updateRegion: async (cartId: string, regionId: string) =>
      (await updateCartRegion(client, cartId, regionId)).cart,
    addOffer: addOnce,
    updateItemQuantity: async (cartId: string, itemId: string, quantity: number) =>
      (await updateCartLineItem(client, cartId, itemId, quantity)).cart,
    removeItem: async (cartId: string, itemId: string) =>
      (await deleteCartLineItem(client, cartId, itemId)).parent ??
      (await retrieveCart(client, cartId)).cart,
    refresh: async (cartId: string) => (await retrieveCart(client, cartId)).cart,
    transfer: async (cartId: string) => {
      const { cart } = await transferCart(client, cartId);
      await storage.setItem(storageKey, cart.id);
      return cart;
    },
    clear,
  };
}
