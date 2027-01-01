import { createCartQueue } from "../lib/cart-queue";
import { addErrorMessage, quantityErrorMessage } from "../lib/cart-error";
import { deliveryDrafts } from "../lib/delivery-draft-store";
import { router } from "expo-router";
import { createBuyerCartFeature } from "@agestyles/features-buyer/cart";
import { explainError } from "@agestyles/api-client/error-cause";
import { isNetworkError } from "@agestyles/api-client/network";
import { useToast } from "@agestyles/ui-native";
import {
  handoffLines,
  parseHandoffCartId,
  withoutHandoffParam,
} from "@agestyles/features-buyer/cart-handoff";
import { buyerHref, sdk } from "../config";
import type { HttpTypes } from "@medusajs/types";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useKeepTrying } from "../hooks/use-keep-trying";
import { useRegion } from "./region-context";

interface CartContextType {
  cart: HttpTypes.StoreCart | null;
  addToCart: (offerId: string, quantity: number) => Promise<void>;
  /** Adds several offers in a row, without a message for each; returns the ones that did not fit. */
  addLines: (lines: { offerId: string; quantity: number }[]) => Promise<string[]>;
  /** With `quiet`, waits that many ms for another change of the same line before sending it. */
  updateItemQuantity: (itemId: string, quantity: number, quiet?: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  retryCart: () => void;
  refreshCart: () => Promise<void>;
  transferCart: () => Promise<string>;
  clearCart: () => Promise<void>;
  /** Remembers this device's cart for a customer who signs out, to give it back later. */
  keepCartFor: (customerId: string) => Promise<void>;
  /** Gives back the cart kept for a customer, unless there is already something in this one. */
  resumeCartOf: (customerId: string) => Promise<boolean>;
  loading: boolean;
  error: string | null;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = "cart_id";
const KEPT_CART_PREFIX = "cart_of_";
/** The cart kept for an account that has been deleted. */
export const forgetCartOf = (customerId: string) =>
  AsyncStorage.removeItem(KEPT_CART_PREFIX + customerId);
/** Cart handed over by the Catálogo whose lines are still to be copied into this device's cart. */
const HANDOFF_STORAGE_KEY = "cart_handoff_source";
const cartQueue = createCartQueue();
// Created on first use: the host app configures the client before any buyer screen renders.
let cartFeatureInstance: ReturnType<typeof createBuyerCartFeature> | null = null;
const cartFeature = () =>
  (cartFeatureInstance ??= createBuyerCartFeature(sdk.client, AsyncStorage, CART_STORAGE_KEY));

let handoff: Promise<void> | null = null;
let handoffArrived = false;

/**
 * A cart built in the public Catálogo arrives as `?cart=cart_…`. Its lines are copied into this
 * device's own cart (see `handoffLines`); the id from the link is never used as Tienda's cart,
 * because whoever wrote the link would know it and Medusa returns a cart to anyone holding its id.
 * The parameter is removed first, so a reload never copies the lines twice.
 */
function adoptHandoffCart(): Promise<void> {
  if (Platform.OS !== "web" || typeof window === "undefined") return Promise.resolve();
  handoff ??= (async () => {
    const cartId = parseHandoffCartId(window.location.search);
    if (!cartId) return;
    window.history.replaceState(
      window.history.state,
      "",
      withoutHandoffParam(window.location.href),
    );
    await AsyncStorage.setItem(HANDOFF_STORAGE_KEY, cartId);
    handoffArrived = true;
  })();
  return handoff;
}

/** True once when this visit came with a cart handed over from the Catálogo (so it opens on the cart). */
export async function takeHandoffArrival(): Promise<boolean> {
  await adoptHandoffCart();
  const arrived = handoffArrived;
  handoffArrived = false;
  return arrived;
}
// Read the address as soon as the app starts: the router rewrites it while the regions load.
void adoptHandoffCart();

export function CartProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [cart, setCart] = useState<HttpTypes.StoreCart | null>(null);
  const [loading, setLoading] = useState(false);
  // Changes of lines asked for and not answered yet: nobody pays meanwhile.
  const [changing, setChanging] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // There may be a cart with products that has not been read: it is never shown as empty (AG-255).
  const [unread, setUnread] = useState(false);
  const { selectedRegion, loading: regionLoading, reloadRegions } = useRegion();

  const load = useCallback(async () => {
    if (!selectedRegion) {
      if (regionLoading || !(await AsyncStorage.getItem(CART_STORAGE_KEY).catch(() => null)))
        return null;
      // The region recovers by itself, and with it the cart.
      setError("No se pudo cargar el carrito. Comprueba tu conexión e inténtalo de nuevo.");
      return null;
    }

    try {
      setLoading(true);
      setError(null);

      await adoptHandoffCart();
      let currentCart = await cartFeature().loadOrCreate(selectedRegion.id);
      const sourceId = await AsyncStorage.getItem(HANDOFF_STORAGE_KEY);
      if (sourceId) {
        // Forget it first: a failure must not copy the same lines again on the next load.
        await AsyncStorage.removeItem(HANDOFF_STORAGE_KEY);
        if (sourceId !== currentCart.id) {
          let failed = 0;
          try {
            const source = await cartFeature().refresh(sourceId);
            for (const line of handoffLines(source)) {
              try {
                currentCart = await cartFeature().addOffer(
                  currentCart.id,
                  line.offer_id,
                  line.quantity,
                );
              } catch {
                failed += 1;
              }
            }
          } catch {
            failed += 1;
          }
          if (failed) {
            setError(
              "Algunos productos que elegiste en el Catálogo ya no están disponibles y no se añadieron.",
            );
          }
        }
      }
      setCart(currentCart);
      setUnread(false);
      return currentCart;
    } catch (cause) {
      setUnread(true);
      setError(explainError(cause, "No se pudo cargar el carrito. Inténtalo de nuevo."));
      return null;
    } finally {
      setLoading(false);
    }
  }, [selectedRegion, regionLoading]);

  // A concurrent load must also share the handoff, otherwise both copy the same lines.
  const inFlight = useRef<ReturnType<typeof load> | null>(null);
  const loadCart = useCallback(() => {
    inFlight.current ??= load().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, [load]);

  // Load cart on mount
  useEffect(() => {
    void loadCart();
  }, [loadCart]);
  const tryAgain = useCallback(async () => Boolean(await loadCart()), [loadCart]);
  useKeepTrying(unread && !cart, tryAgain);

  // Update cart's region when selected region changes
  useEffect(() => {
    const updateCartRegion = async () => {
      if (!cart || !selectedRegion || cart.region_id === selectedRegion.id) {
        return;
      }

      try {
        setLoading(true);
        const updatedCart = await cartFeature().updateRegion(cart.id, selectedRegion.id);
        setCart(updatedCart);
      } catch (cause) {
        setError(
          explainError(cause, "No se pudo actualizar la región de entrega. Inténtalo de nuevo."),
        );
      } finally {
        setLoading(false);
      }
    };

    updateCartRegion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRegion]);

  const addToCart = async (offerId: string, quantity: number) => {
    try {
      let currentCart = cart;

      if (!currentCart) {
        currentCart = await loadCart();
        if (!currentCart) throw new Error("Could not create cart");
      }

      setLoading(true);
      setError(null);

      const updatedCart = await cartFeature().addOffer(currentCart.id, offerId, quantity);
      setCart(updatedCart);
      toast.show(
        quantity > 1 ? `${quantity} unidades agregadas al carrito` : "Agregado al carrito",
        "success",
        {
          label: "Ver carrito",
          onPress: () => router.navigate(buyerHref("/(drawer)/(tabs)/(cart)")),
        },
      );
    } catch (err) {
      const message = addErrorMessage(err, quantity);
      setError(message);
      toast.show(message, "error");
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const addLines = async (lines: { offerId: string; quantity: number }[]) => {
    let current = cart ?? (await loadCart());
    if (!current) throw new Error("No se pudo cargar el carrito.");
    setLoading(true);
    const failed: string[] = [];
    try {
      for (const { offerId, quantity } of lines) {
        try {
          current = await cartFeature().addOffer(current.id, offerId, quantity);
        } catch (cause) {
          if (isNetworkError(cause)) throw cause;
          failed.push(offerId);
        }
      }
      return failed;
    } finally {
      setCart(current);
      setLoading(false);
    }
  };

  /** Taking products out may leave a coupon below its minimum: it comes off, saying why (AG-203). */
  const withValidCoupons = async (changed: HttpTypes.StoreCart) => {
    if (!changed.promotions?.length) return changed;
    try {
      const { removed } = await sdk.client.fetch<{ removed: { code: string; message: string }[] }>(
        "/store/agestyles/cart-coupon",
        { method: "POST", body: { cart_id: changed.id, recheck: true } },
      );
      if (!removed.length) return changed;
      toast.show(`Hemos quitado el cupón ${removed[0].code}. ${removed[0].message}`, "info");
      return await cartFeature().refresh(changed.id);
    } catch {
      // The server checks it again before the purchase.
      return changed;
    }
  };

  const updateItemQuantity = async (itemId: string, quantity: number, quiet = 0) => {
    if (!cart) return;
    setChanging((count) => count + 1);
    try {
      await cartQueue.change(
        itemId,
        async () => {
          setError(null);
          const updatedCart = await cartFeature().updateItemQuantity(cart.id, itemId, quantity);
          setCart(await withValidCoupons(updatedCart));
        },
        quiet,
      );
    } catch (err) {
      toast.show(quantityErrorMessage(err), "error");
      // It may have been applied before the answer was lost: what is shown is what the server has.
      await cartQueue
        .run(async () => setCart(await cartFeature().refresh(cart.id)))
        .catch(() => undefined);
      throw err;
    } finally {
      setChanging((count) => count - 1);
    }
  };

  const removeItem = async (itemId: string) => {
    if (!cart) return;
    setChanging((count) => count + 1);
    try {
      await cartQueue.remove(itemId, async () => {
        setError(null);
        const updatedCart = await cartFeature().removeItem(cart.id, itemId);
        setCart(updatedCart && (await withValidCoupons(updatedCart)));
      });
      toast.show("Quitado del carrito");
    } catch (err) {
      const message = explainError(
        err,
        "No se pudo quitar el producto del carrito. Inténtalo de nuevo.",
      );
      setError(message);
      toast.show(message, "error");
      throw err;
    } finally {
      setChanging((count) => count - 1);
    }
  };

  const refreshCart = async () => {
    if (!cart) throw new Error("No hay carrito activo.");

    try {
      const updatedCart = await cartFeature().refresh(cart.id);
      setCart(updatedCart);
    } catch (cause) {
      const message = explainError(cause, "No se pudo actualizar el carrito. Inténtalo de nuevo.");
      setError(message);
      throw new Error(message);
    }
  };

  const transferCart = useCallback(async () => {
    let currentCart = cart;
    if (!currentCart) currentCart = await loadCart();
    if (!currentCart) throw new Error("Could not load cart");

    const transferredCart = await cartFeature().transfer(currentCart.id);
    setCart(transferredCart);
    return transferredCart.id;
  }, [cart, loadCart]);

  /** After buying or signing out: nothing written for that cart stays on the device either. */
  const clearCart = async () => {
    void deliveryDrafts.forget();
    setCart(null);
    const newCart = await cartFeature().clear(selectedRegion?.id);
    setCart(newCart);
  };

  const keepCartFor = useCallback(
    async (customerId: string) => {
      const key = KEPT_CART_PREFIX + customerId;
      if (cart?.items?.length) await AsyncStorage.setItem(key, cart.id);
      else await AsyncStorage.removeItem(key);
    },
    [cart],
  );

  const resumeCartOf = useCallback(
    async (customerId: string) => {
      if (cart?.items?.length) return false;
      const saved = await AsyncStorage.getItem(KEPT_CART_PREFIX + customerId);
      if (!saved) return false;
      const kept = await cartFeature().refresh(saved);
      await AsyncStorage.removeItem(KEPT_CART_PREFIX + customerId);
      if (kept.completed_at || !kept.items?.length) return false;
      await AsyncStorage.setItem(CART_STORAGE_KEY, kept.id);
      setCart(kept);
      return true;
    },
    [cart],
  );

  return (
    <CartContext.Provider
      value={{
        cart,
        addToCart,
        addLines,
        updateItemQuantity,
        removeItem,
        retryCart: () => void (selectedRegion ? loadCart() : reloadRegions()),
        refreshCart,
        transferCart,
        clearCart,
        keepCartFor,
        resumeCartOf,
        loading: loading || changing > 0 || (regionLoading && !cart),
        error,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
