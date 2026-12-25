"use client";

import {
  apiMessage,
  errorCause,
  explainError,
  isStockError,
} from "@agestyles/api-client/error-cause";
import { Toaster, toast } from "sonner";
import type { HttpTypes } from "@medusajs/types";
import { buildHandoffUrl } from "@agestyles/features-buyer/cart-handoff";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { createCartFeature } from "@/lib/cart-feature";
import type { PublicStoreConfig } from "@/lib/catalog";

const STORAGE_KEY = "agestyles.catalog.cart_id";

type CartContextValue = {
  /** False when the shop has no public configuration: the buttons then lead to the app. */
  available: boolean;
  cart: HttpTypes.StoreCart | null;
  count: number;
  busy: boolean;
  drawerOpen: boolean;
  checkoutUrl: string | null;
  currency: string;
  openDrawer: () => void;
  closeDrawer: () => void;
  addOffer: (offerId: string, quantity: number) => Promise<boolean>;
  setQuantity: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  /** «Ir a pagar»: the lines move to Tienda, so this browser forgets its Catálogo cart. */
  handOff: () => void;
  /** Public Store API access, for anonymous events (AG-59); empty when unconfigured. */
  apiUrl: string;
  publishableKey: string;
};

const CartContext = createContext<CartContextValue | null>(null);

const browserStorage = {
  async getItem(key: string) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async setItem(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Private mode: the cart still works for this visit.
    }
  },
  async removeItem(key: string) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Nothing to clean up.
    }
  },
};

/** What happened with a failed cart call; library errors in English are never shown. */
function cartErrorMessage(error: unknown): string {
  if (isStockError(error)) {
    return "La tienda no tiene tantas unidades de este producto. Tu carrito sigue igual.";
  }
  const text = apiMessage(error);
  if (text) return text;
  return errorCause(error) === "refused"
    ? "Esta opción ya no está disponible. Actualiza la página para ver las actuales."
    : explainError(error, "No se pudo actualizar el carrito. Inténtalo de nuevo.");
}

export function CartProvider({
  config,
  buyerAppUrl,
  children,
}: {
  config: PublicStoreConfig | null;
  buyerAppUrl: string;
  children: ReactNode;
}) {
  // The cart's client is downloaded with the first saved cart or purchase, not on every visit.
  const feature = useMemo(() => {
    if (!config) return null;
    let loading: Promise<ReturnType<typeof createCartFeature>> | null = null;
    return () => {
      loading ??= import("@/lib/cart-feature")
        .then((module) => module.createCartFeature(config, browserStorage, STORAGE_KEY))
        .catch((cause) => {
          // A lost connection must not disable the cart until the page is reloaded.
          loading = null;
          throw cause;
        });
      return loading;
    };
  }, [config]);

  const [cart, setCart] = useState<HttpTypes.StoreCart | null>(null);
  const [busy, setBusy] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const cartRef = useRef<HttpTypes.StoreCart | null>(null);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  // Pick up the cart left in this browser, to show the counter. Nothing is created until an add.
  useEffect(() => {
    if (!feature) return;
    let active = true;
    void browserStorage
      .getItem(STORAGE_KEY)
      .then(async (saved) => (saved ? (await feature()).restore() : null))
      .then((current) => {
        if (active && !cartRef.current && current) setCart(current);
      })
      .catch(() => {
        if (active)
          toast.error(
            "No se pudo recuperar el carrito. Recarga la página para volver a intentarlo.",
          );
      });
    return () => {
      active = false;
    };
  }, [feature]);

  const run = useCallback(async (action: () => Promise<HttpTypes.StoreCart | null>) => {
    setBusy(true);
    try {
      const next = await action();
      if (next) setCart(next);
      return true;
    } catch (cause) {
      toast.error(cartErrorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const addOffer = useCallback(
    async (offerId: string, quantity: number) => {
      if (!feature || !config) return false;
      if (!navigator.onLine) {
        // A saved copy of a page is read-only (AG-80): prices and stock may have changed.
        toast.error("Conéctate a internet para agregar productos al carrito.");
        return false;
      }
      const ok = await run(async () => {
        const cartApi = await feature();
        const current = cartRef.current ?? (await cartApi.loadOrCreate(config.regionId));
        return cartApi.addOffer(current.id, offerId, quantity);
      });
      if (ok) {
        setDrawerOpen(true);
        toast.success(
          quantity === 1 ? "Añadido al carrito" : quantity + " unidades añadidas al carrito",
        );
      }
      return ok;
    },
    [config, feature, run],
  );

  const setQuantity = useCallback(
    async (itemId: string, quantity: number) => {
      const current = cartRef.current;
      if (!feature || !current) return;
      await run(async () => (await feature()).updateItemQuantity(current.id, itemId, quantity));
    },
    [feature, run],
  );

  const removeItem = useCallback(
    async (itemId: string) => {
      const current = cartRef.current;
      if (!feature || !current) return;
      await run(async () => (await feature()).removeItem(current.id, itemId));
    },
    [feature, run],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      available: Boolean(feature),
      cart,
      count: (cart?.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
      busy,
      drawerOpen,
      checkoutUrl: cart ? buildHandoffUrl(buyerAppUrl, cart.id) : null,
      currency: config?.currency ?? cart?.currency_code ?? "usd",
      openDrawer: () => setDrawerOpen(true),
      closeDrawer: () => setDrawerOpen(false),
      addOffer,
      setQuantity,
      removeItem,
      handOff: () => {
        // Tienda copies the lines into its own cart; keeping this one would show them twice.
        void browserStorage.removeItem(STORAGE_KEY);
        setCart(null);
        setDrawerOpen(false);
      },
      apiUrl: config?.apiUrl ?? "",
      publishableKey: config?.publishableKey ?? "",
    }),
    [addOffer, buyerAppUrl, busy, cart, config, drawerOpen, feature, removeItem, setQuantity],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <Toaster
        theme="system"
        position="bottom-center"
        duration={3000}
        containerAriaLabel="Avisos"
        toastOptions={{
          style: { background: "var(--paper)", color: "var(--ink)", borderColor: "var(--line)" },
        }}
      />
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart needs a CartProvider.");
  return value;
}
