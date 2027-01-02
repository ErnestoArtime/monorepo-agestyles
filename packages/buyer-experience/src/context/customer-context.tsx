import { thisDeviceId, unregisterThisDevice } from "@agestyles/features-notifications";
import { notificationsFetcher } from "../lib/notifications-fetcher";
import { redeemGuestLink } from "../lib/guest-link";
import { sdk } from "../config";
import type { HttpTypes } from "@medusajs/types";
import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useKeepTrying } from "../hooks/use-keep-trying";
import { useToast } from "@agestyles/ui-native";
import { forgetCartOf, useCart } from "./cart-context";
import { forgetFavorites, useFavorites } from "./favorites-context";

type CustomerContextValue = {
  customer: HttpTypes.StoreCustomer | null;
  loading: boolean;
  /** There is a saved session but the server could not be asked about it (AG-196). */
  unreachable: boolean;
  /** Asks the server about the saved session again; a rejected one is closed. */
  checkSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  /** Deletes the account for good and forgets it on this device (AG-215). */
  deleteAccount: (password: string) => Promise<void>;
  /**
   * Changes the password and closes the other devices. False when this one has to sign in again.
   */
  changePassword: (current: string, next: string) => Promise<boolean>;
  /** Saves name and phone of the signed-in customer (Mi cuenta). */
  updateProfile: (input: { firstName: string; lastName: string; phone: string }) => Promise<void>;
};

const CustomerContext = createContext<CustomerContextValue | null>(null);

export function CustomerProvider({ children }: { children: ReactNode }) {
  const [customer, setCustomer] = useState<HttpTypes.StoreCustomer | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const toast = useToast();
  const linkedCartId = useRef<string | null>(null);
  const transferInFlight = useRef(false);
  const { cart, transferCart, clearCart, keepCartFor, resumeCartOf } = useCart();

  /** Purchases without account whose email link was opened here: before showing any list of them. */
  const linkPurchases = useCallback(
    async (email: string) => {
      const result = await redeemGuestLink(email);
      if (result) toast.show(result.message, result.ok ? "success" : "error");
    },
    [toast],
  );

  /** True when the server answered, whatever it said about the session. */
  const restore = useCallback(async () => {
    // Without a saved session there is nobody to ask for (AG-159).
    const token = await sdk.client.getToken();
    try {
      const saved = token ? (await sdk.store.customer.retrieve()).customer : null;
      if (saved) await linkPurchases(saved.email);
      // Someone may have signed in or out while the answer was on its way.
      if ((await sdk.client.getToken()) === token) setCustomer(saved);
      setUnreachable(false);
      return true;
    } catch (error) {
      // Only the server closes a session: without connection it is still open, just unverified.
      if ((error as { status?: number } | null)?.status !== 401) {
        setUnreachable(true);
        return false;
      }
      if ((await sdk.client.getToken()) === token) {
        await sdk.client.clearToken();
        setCustomer(null);
        linkedCartId.current = null;
        toast.show("Tu sesión ha caducado. Vuelve a entrar.", "info");
      }
      setUnreachable(false);
      return true;
    }
  }, [linkPurchases, toast]);

  useEffect(() => {
    void restore()
      .catch(() => false)
      .finally(() => setLoading(false));
  }, [restore]);

  // It recovers by itself when the connection is back or the app is opened again.
  useKeepTrying(unreachable, restore);

  const { restored: favoritesRestored, setOwner } = useFavorites();
  useLayoutEffect(() => {
    // Without connection it is not known who is there: the last person's stay.
    // Once the session is known, clear the previous list before a visible paint. Initial restore
    // and owner readiness are separate: a newer login must be observed during an older switch.
    if (favoritesRestored && !loading && !unreachable) setOwner(customer?.id ?? null);
  }, [customer?.id, favoritesRestored, loading, setOwner, unreachable]);

  const checkSession = useCallback(async () => {
    await restore();
  }, [restore]);

  const linkCurrentCart = useCallback(async () => {
    transferInFlight.current = true;
    try {
      const cartId = await transferCart();
      linkedCartId.current = cartId;
    } finally {
      transferInFlight.current = false;
    }
  }, [transferCart]);

  useEffect(() => {
    if (!customer || !cart || linkedCartId.current === cart.id || transferInFlight.current) return;

    void linkCurrentCart().catch((error) => {
      console.warn("Could not link the cart to the customer account:", error);
    });
  }, [cart, customer, linkCurrentCart]);

  const login = useCallback(
    async (email: string, password: string) => {
      let result: Awaited<ReturnType<typeof sdk.auth.login>>;
      try {
        result = await sdk.auth.login("customer", "emailpass", { email, password });
      } catch (error) {
        if ((error as { status?: number } | null)?.status !== 401) throw error;
        // An account from the old catalog (AG-32 phase C) moves its password on its first
        // sign-in: the API checks it against the old catalog and then the normal sign-in works.
        const legacy = await sdk.client
          .fetch<{ migrated: boolean }>("/store/agestyles/legacy-login", {
            method: "POST",
            body: { email, password },
          })
          .catch(() => ({ migrated: false }));
        if (!legacy.migrated) throw error;
        result = await sdk.auth.login("customer", "emailpass", { email, password });
      }
      if (typeof result !== "string") {
        throw new Error(
          "This sign-in method needs an additional step that is not available in the app yet.",
        );
      }

      const { customer: currentCustomer } = await sdk.store.customer.retrieve();
      // Carts are best effort: the sign-in already succeeded. The one left when signing out comes
      // back; otherwise the guest's becomes the customer's.
      const resumed = await resumeCartOf(currentCustomer.id).catch(() => false);
      if (!resumed)
        await linkCurrentCart().catch((error) => {
          console.warn("Could not link the cart to the customer account:", error);
        });
      await linkPurchases(currentCustomer.email);
      setCustomer(currentCustomer);
      setUnreachable(false);
    },
    [linkCurrentCart, linkPurchases, resumeCartOf],
  );

  const register = useCallback(
    async ({
      email,
      password,
      firstName,
      lastName,
    }: {
      email: string;
      password: string;
      firstName: string;
      lastName: string;
    }) => {
      await sdk.auth.register("customer", "emailpass", { email, password });
      await sdk.store.customer.create({
        email,
        first_name: firstName,
        last_name: lastName,
      });

      const result = await sdk.auth.login("customer", "emailpass", { email, password });
      if (typeof result !== "string") {
        throw new Error(
          "This sign-in method needs an additional step that is not available in the app yet.",
        );
      }

      const { customer: currentCustomer } = await sdk.store.customer.retrieve();
      // Linking the guest cart is best effort: the sign-in already succeeded.
      await linkCurrentCart().catch((error) => {
        console.warn("Could not link the cart to the customer account:", error);
      });
      await linkPurchases(currentCustomer.email);
      setCustomer(currentCustomer);
      setUnreachable(false);
    },
    [linkCurrentCart, linkPurchases],
  );

  const logout = useCallback(async () => {
    // The session is still valid here, so the server can stop pushing to this device.
    await unregisterThisDevice(notificationsFetcher, "store").catch(() => undefined);
    if (customer) await keepCartFor(customer.id).catch(() => undefined);
    await sdk.auth.logout();
    setCustomer(null);
    linkedCartId.current = null;
    await clearCart();
  }, [clearCart, customer, keepCartFor]);

  const deleteAccount = useCallback(
    async (password: string) => {
      await sdk.client.fetch("/store/agestyles/account/delete", {
        method: "POST",
        body: { password },
      });
      // From here it no longer exists: nothing on this device may keep it open.
      if (customer) {
        await forgetCartOf(customer.id).catch(() => undefined);
        await forgetFavorites(customer.id).catch(() => undefined);
      }
      await sdk.client.clearToken();
      setCustomer(null);
      linkedCartId.current = null;
      await clearCart().catch(() => undefined);
    },
    [clearCart, customer],
  );

  const changePassword = useCallback(async (current: string, next: string) => {
    const { token } = await sdk.client.fetch<{ token?: string }>(
      "/store/agestyles/account/password",
      {
        method: "POST",
        body: {
          current_password: current,
          new_password: next,
          device_id: await thisDeviceId("store").catch(() => null),
        },
      },
    );
    if (token) {
      await sdk.client.setToken(token);
      return true;
    }
    // A login with a second step takes it again: the old session no longer counts.
    await sdk.client.clearToken();
    setCustomer(null);
    linkedCartId.current = null;
    return false;
  }, []);

  const updateProfile = useCallback(
    async ({
      firstName,
      lastName,
      phone,
    }: {
      firstName: string;
      lastName: string;
      phone: string;
    }) => {
      const { customer: updated } = await sdk.store.customer.update({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: phone.trim() || null,
      });
      setCustomer(updated);
    },
    [],
  );

  return (
    <CustomerContext.Provider
      value={{
        customer,
        loading,
        unreachable: unreachable && !customer,
        checkSession,
        login,
        register,
        logout,
        deleteAccount,
        changePassword,
        updateProfile,
      }}
    >
      {children}
    </CustomerContext.Provider>
  );
}

export function useCustomer() {
  const context = useContext(CustomerContext);
  if (!context) throw new Error("useCustomer must be used within a CustomerProvider");
  return context;
}
