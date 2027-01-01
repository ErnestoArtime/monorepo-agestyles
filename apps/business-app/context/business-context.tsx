import AsyncStorage from "@react-native-async-storage/async-storage";
import Medusa from "@medusajs/js-sdk";
import {
  actorStorage,
  forgetAccess,
  openStoreAccess,
  rememberAccess,
  renewAccess,
  type LoginMode,
} from "./device-access";
import { keepTrying } from "@agestyles/api-client/keep-trying";
import { useToast } from "@agestyles/ui-native";
import { AppState } from "react-native";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  forgetOffline,
  readCopy,
  readOrdersCopy,
  readOfflineSession,
  saveOfflineSession,
} from "../lib/offline-store";
import { sellerSelectionQueue, selectedMembership } from "../lib/seller-selection";
import { isNetworkError, withNetworkRetry, withTimeout } from "../lib/network";
import {
  loginBusinessActor,
  pairBuyerActor,
} from "@agestyles/features-buyer/business-buyer-session";
import { thisDeviceId, unregisterThisDevice } from "@agestyles/features-notifications";
import { toFetcher } from "../lib/notifications";
import type { PrivateFile } from "../lib/private-file";
import { isRejected } from "./admin-actor";
import { useAdmin } from "./admin-context";
import { buyerSdk } from "./buyer-actor";

export type Seller = {
  id: string;
  name: string;
  handle: string;
  role_id?: string;
  logo?: string | null;
  status?: string;
  status_reason?: string | null;
};
/** Suspended or closed: the server answers nothing about it, so it cannot be opened (AG-203). */
export const isStoreBlocked = ({ status }: Seller) =>
  status === "suspended" || status === "terminated";
type Permission = "view" | "edit" | "manage" | "none";
type Member = {
  id: string;
  is_owner?: boolean;
  role_id?: string;
  permissions?: Record<string, Permission>;
  /** The signed-in person, to show who is using Negocio and with which role. */
  member?: {
    id?: string;
    email?: string | null;
    first_name?: string | null;
    last_name?: string | null;
  };
};
type PersonName = { first_name: string; last_name: string | null };
type OfflineSession = { seller: Seller; member: Member };
type BusinessContextValue = {
  ready: boolean;
  /** There is a saved session but the server could not be asked about it (AG-196). */
  unreachable: boolean;
  /** Asks the server about the saved session again. */
  retrySession: () => Promise<void>;
  /** Opens the last store to sell without connection (AG-226); null when it is not prepared. */
  openOffline: (() => void) | null;
  loading: boolean;
  error: string;
  sellers: Seller[];
  seller: Seller | null;
  member: Member | null;
  login: (email: string, password: string, mode?: LoginMode) => Promise<void>;
  logout: () => Promise<void>;
  /** «Mi cuenta» (AG-257): the name of the signed-in person. */
  saveName: (name: PersonName) => Promise<void>;
  /**
   * Closes this account on every other device, with a new password or with the same one. False
   * when this phone could not be remembered again.
   */
  closeOthers: (currentPassword: string, newPassword?: string) => Promise<boolean>;
  /** The membership in the store it opens, or nothing when another choice took its place. */
  selectSeller: (seller: Seller) => Promise<Member | undefined>;
  /**
   * After «Gestionar esta tienda» (AG-253): opens it with the session the administration gave.
   * False when it cannot be opened now, because it is suspended.
   */
  openManaged: (sellerId: string, token: string) => Promise<boolean>;
  /** After «Dejar de gestionarla»: the store is no longer among the ones of this person. */
  leaveManaged: (sellerId: string) => Promise<void>;
  /** For a store that is not open here: a suspended one still has orders to finish (AG-253). */
  requestFor: <T>(sellerId: string, path: string, method?: string, body?: unknown) => Promise<T>;
  request: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  /** Non-JSON downloads (CSV exports) for the selected seller. */
  requestText: (path: string, accept?: string) => Promise<string>;
  /** An image made by the API for the selected seller, as a `data:` address. */
  requestImage: (path: string) => Promise<string>;
  /** Multipart upload of product photos to Mercur's `/vendor/uploads` (AG-26). */
  upload: (form: FormData) => Promise<{ files: { id: string; url: string }[] }>;
  /** One file as it is, to a route that takes it raw (AG-223). */
  uploadFile: <T>(path: string, bytes: Uint8Array<ArrayBuffer>) => Promise<T>;
  /** A private file of the selected store, to download with its session. */
  privateFile: (path: string) => Promise<PrivateFile>;
  reloadSellers: () => Promise<Seller[]>;
  /** The last request could not reach the server (AG-126); cleared by the next answer. */
  offline: boolean;
  /** Asks the server again; true when it answers. */
  checkConnection: () => Promise<boolean>;
};

const baseUrl = process.env.EXPO_PUBLIC_MEDUSA_URL || "http://127.0.0.1:19081";
const publishableKey = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY || "";
/** Why a session the server refused is over: it says when another device closed it (AG-304). */
const sessionOver = (cause: unknown) =>
  /otro dispositivo/i.test((cause as Error)?.message ?? "")
    ? "Tu sesión se cerró desde otro dispositivo. Vuelve a entrar."
    : "Tu sesión ha caducado. Vuelve a entrar.";
/** Last store opened, so a reload or a shared link reopens it (AG-41). */
const SELECTED_SELLER_KEY = "agestyles.business.selected-seller";
const storage = actorStorage("member");
const sdk: any = new Medusa({
  baseUrl,
  publishableKey,
  auth: { type: "jwt", jwtTokenStorageMethod: "custom", storage },
});

const BusinessContext = createContext<BusinessContextValue | null>(null);

/** `expired`: the emailed link is invalid, already used or too old. */
export class PasswordResetError extends Error {
  constructor(readonly kind: "expired" | "failed") {
    super(kind);
    this.name = "PasswordResetError";
  }
}

/**
 * Asks for the reset email. The server answers the same whether or not the account exists, so
 * only a failure to reach it is reported.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  await sdk.auth.resetPassword("member", "emailpass", { identifier: email.trim() });
}

export async function completePasswordReset(token: string, password: string): Promise<void> {
  try {
    await sdk.auth.updateProvider("member", "emailpass", { password }, token);
  } catch (cause) {
    const status = (cause as { status?: number } | null)?.status;
    throw new PasswordResetError(status === 401 || status === 403 ? "expired" : "failed");
  }
}

/**
 * Accepts an invitation to a store's team. Who already works in another store signs in with their
 * password; anyone else gets their account with the one they choose.
 */
export async function acceptTeamInvite(input: {
  token: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}) {
  const credentials = { email: input.email, password: input.password };
  const access = async (path: string) =>
    ((await sdk.client.fetch(path, { method: "POST", body: credentials })) as { token: string })
      .token;
  const token = await access("/auth/member/emailpass").catch((cause) => {
    if (!isRejected(cause)) throw cause;
    return access("/auth/member/emailpass/register");
  });
  await sdk.client.fetch("/vendor/members/invites/accept", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: {
      invite_token: input.token,
      first_name: input.firstName,
      last_name: input.lastName || undefined,
    },
  });
}

async function unwrap<T>(result: any): Promise<T> {
  return (result?.data ?? result) as T;
}

export function BusinessProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [sessionUnreachable, setSessionUnreachable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [offline, setOffline] = useState(false);
  const [offlineSession, setOfflineSession] = useState<OfflineSession | null>(null);
  const openSeller = useRef<string | null>(null);
  useEffect(() => {
    openSeller.current = seller?.id ?? null;
  }, [seller]);
  const { admin, adminUnreachable, loginAdmin, logoutAdmin, refreshAdmin } = useAdmin();
  const toast = useToast();
  const adminOpen = useRef(false);
  useEffect(() => {
    adminOpen.current = Boolean(admin);
  }, [admin]);

  /** Closes the store session only if the server rejects it: not every 401 means that. */
  const closeIfRejected = useCallback(async () => {
    try {
      await sdk.client.fetch("/vendor/sellers?limit=1");
    } catch (cause) {
      if (!isRejected(cause)) return;
      await sdk.client.clearToken();
      await forgetOffline();
      setSeller(null);
      setMember(null);
      setSellers([]);
      // The entry writes it; an administrator stays inside without going through it.
      setError(sessionOver(cause));
      if (adminOpen.current) toast.show(sessionOver(cause), "info");
    }
  }, [toast]);

  const reloadSellers = useCallback(async () => {
    const result: any = await withNetworkRetry(() => sdk.client.fetch("/vendor/sellers?limit=50"));
    const data = result?.data ?? result;
    const memberships = data?.seller_members ?? data?.members ?? [];
    const choices = memberships
      .map((entry: any) => ({
        id: entry.seller?.id ?? entry.seller_id,
        name: entry.seller?.name ?? entry.seller?.handle ?? "Tienda",
        handle: entry.seller?.handle ?? "",
        logo: entry.seller?.logo ?? null,
        role_id: entry.role_id,
        status: entry.seller?.status,
        status_reason: entry.seller?.status_reason ?? null,
      }))
      .filter((entry: Seller) => Boolean(entry.id));
    setSellers(choices);
    // The open store keeps its place, with the name or the logo it has now.
    setSeller((open) => {
      const now = choices.find(({ id }: Seller) => id === open?.id);
      return open && now && (now.name !== open.name || now.logo !== open.logo)
        ? { ...open, name: now.name, logo: now.logo }
        : open;
    });
    return choices;
  }, []);

  const request = useCallback(
    async <T,>(path: string, method = "GET", body?: unknown) => {
      if (!seller && path !== "/vendor/sellers")
        throw new Error("Selecciona una tienda para continuar.");
      const send = () =>
        sdk.client.fetch(path, {
          method,
          ...(body === undefined ? {} : { body }),
          headers: seller ? { "x-seller-id": seller.id } : {},
        });
      try {
        // Reads are retried when the connection drops. A write is only repeated when it carries
        // its attempt (AG-195), which the server recognises instead of recording it twice.
        const repeatable =
          method.toUpperCase() === "GET" ||
          Boolean((body as { request_id?: string } | undefined)?.request_id);
        const result = await (repeatable ? withNetworkRetry(send) : send());
        setOffline(false);
        return unwrap<T>(result);
      } catch (cause) {
        if (isNetworkError(cause)) setOffline(true);
        else setOffline(false);
        if (isRejected(cause)) void closeIfRejected();
        // Suspended or closed while it was open: back to the list, which says why (AG-203).
        if (/seller account is (suspended|terminated)/i.test((cause as Error)?.message ?? "")) {
          await reloadSellers().catch(() => undefined);
          setSeller(null);
          setMember(null);
        }
        throw cause;
      }
    },
    [closeIfRejected, reloadSellers, seller],
  );

  const checkConnection = useCallback(async () => {
    try {
      await sdk.client.fetch("/vendor/sellers?limit=1");
      setOffline(false);
      return true;
    } catch (cause) {
      // Any answer from the server (even 401) means the connection is back.
      const back = !isNetworkError(cause);
      setOffline(!back);
      return back;
    }
  }, []);

  const download = useCallback(
    async <T,>(path: string, accept: string, read: (response: Response) => Promise<T>) => {
      if (!seller) throw new Error("Selecciona una tienda para continuar.");
      // Without an application/json accept header the SDK returns the raw Response.
      try {
        const content = await withNetworkRetry(async () =>
          read(await sdk.client.fetch(path, { headers: { "x-seller-id": seller.id, accept } })),
        );
        setOffline(false);
        return content;
      } catch (cause) {
        setOffline(isNetworkError(cause));
        throw cause;
      }
    },
    [seller],
  );
  const requestText = useCallback(
    (path: string, accept = "text/csv") => download(path, accept, (response) => response.text()),
    [download],
  );
  const requestImage = useCallback(
    (path: string) =>
      download(path, "image/jpeg", async (response) => {
        const blob = await response.blob();
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
          reader.readAsDataURL(blob);
        });
      }),
    [download],
  );

  const upload = useCallback(
    async (form: FormData) => {
      if (!seller) throw new Error("Selecciona una tienda para continuar.");
      // A null content-type lets the runtime set the multipart boundary.
      try {
        const result = await sdk.client.fetch("/vendor/uploads", {
          method: "POST",
          body: form,
          headers: { "x-seller-id": seller.id, "content-type": null },
        });
        setOffline(false);
        return unwrap<{ files: { id: string; url: string }[] }>(result);
      } catch (cause) {
        // Uploads are not retried here: the form keeps the photo pending (AG-126).
        if (isNetworkError(cause)) setOffline(true);
        throw cause;
      }
    },
    [seller],
  );

  const uploadFile = useCallback(
    async <T,>(path: string, bytes: Uint8Array<ArrayBuffer>) => {
      if (!seller) throw new Error("Selecciona una tienda para continuar.");
      try {
        const result = await sdk.client.fetch(path, {
          method: "POST",
          body: bytes,
          headers: { "x-seller-id": seller.id, "content-type": "application/octet-stream" },
        });
        setOffline(false);
        return unwrap<T>(result);
      } catch (cause) {
        if (isNetworkError(cause)) setOffline(true);
        throw cause;
      }
    },
    [seller],
  );

  const privateFile = useCallback(
    async (path: string) => {
      if (!seller) throw new Error("Selecciona una tienda para continuar.");
      return {
        url: baseUrl.replace(/\/+$/, "") + path,
        headers: {
          authorization: `Bearer ${await sdk.client.getToken()}`,
          "x-publishable-api-key": publishableKey,
          "x-seller-id": seller.id,
        },
      };
    },
    [seller],
  );

  const [selection] = useState(sellerSelectionQueue);
  const selectSeller = useCallback(
    async (choice: Seller) => {
      setLoading(true);
      setError("");
      return selection.run(async (current) => {
        try {
          // Both only need the store id, so they go together instead of one after the other.
          const result = await selectedMembership<any>(
            sdk.client.fetch("/vendor/sellers/select", {
              method: "POST",
              body: { seller_id: choice.id },
            }),
            sdk.client.fetch(
              "/vendor/members/me?fields=id,is_owner,role_id,permissions,member.id,member.email,member.first_name,member.last_name",
              { headers: { "x-seller-id": choice.id } },
            ),
          );
          if (!current()) return;
          await AsyncStorage.setItem(SELECTED_SELLER_KEY, choice.id).catch(() => undefined);
          if (!current()) return;
          setSeller(choice);
          const data = result?.data ?? result;
          // Mercur returns { seller_member: {...} }; older shapes are still accepted.
          const membership: Member = data?.seller_member ?? data?.member ?? data;
          setMember(membership);
          setSessionUnreachable(false);
          const { id, is_owner, role_id, permissions } = membership;
          // Without the person's name or address: it is only to open the till.
          void saveOfflineSession({
            seller: choice,
            member: { id, is_owner, role_id, permissions, member: { id: membership.member?.id } },
          } satisfies OfflineSession);
          return membership;
        } catch (cause) {
          if (!current()) return;
          // Without connection the store that was open stays, to keep selling (AG-226).
          if (isNetworkError(cause) && openSeller.current) throw cause;
          setSeller(null);
          setMember(null);
          setError("No se pudo abrir esta tienda.");
          throw cause;
        } finally {
          if (current()) setLoading(false);
        }
      });
    },
    [selection],
  );

  const openManaged = useCallback(
    async (sellerId: string, token: string) => {
      await openStoreAccess(token);
      const choices = await reloadSellers();
      setSessionUnreachable(false);
      const choice = choices.find(({ id }: Seller) => id === sellerId);
      if (!choice || isStoreBlocked(choice)) return false;
      await selectSeller(choice);
      return true;
    },
    [reloadSellers, selectSeller],
  );
  const leaveManaged = useCallback(
    async (sellerId: string) => {
      if (openSeller.current === sellerId) {
        await selection.cancel();
        await AsyncStorage.removeItem(SELECTED_SELLER_KEY).catch(() => undefined);
        await forgetOffline();
        setSeller(null);
        setMember(null);
      }
      // Without a team session there is no list to read.
      if (await sdk.client.getToken()) await reloadSellers().catch(() => undefined);
    },
    [reloadSellers, selection],
  );
  const requestFor = useCallback(
    async <T,>(sellerId: string, path: string, method = "GET", body?: unknown) => {
      const send = () =>
        sdk.client.fetch(path, {
          method,
          ...(body === undefined ? {} : { body }),
          headers: { "x-seller-id": sellerId },
        });
      try {
        return unwrap<T>(await (method === "GET" ? withNetworkRetry(send) : send()));
      } catch (cause) {
        if (isRejected(cause)) void closeIfRejected();
        throw cause;
      }
    },
    [closeIfRejected],
  );

  const logout = useCallback(async () => {
    await selection.cancel();
    // A cancelled selection no longer clears it, and the sign-in button waits for it.
    setLoading(false);
    // Before the session is dropped: the device removal needs the selected store.
    if (seller) {
      try {
        await unregisterThisDevice(toFetcher(request), "vendor");
      } catch {
        // Signing out must never depend on the push token being removed.
      }
    }
    await forgetAccess();
    await sdk.client.clearToken();
    await forgetOffline();
    await logoutAdmin();
    await AsyncStorage.removeItem(SELECTED_SELLER_KEY).catch(() => undefined);
    setSeller(null);
    setMember(null);
    setSellers([]);
    setError("");
    setSessionUnreachable(false);
    // Still ready: there is no session to read any more, and the sign-in waits for this (AG-202).
    setReady(true);
  }, [logoutAdmin, request, seller, selection]);

  const saveName = useCallback(
    async (name: PersonName) => {
      const { member: saved } = await request<{ member: PersonName }>(
        "/vendor/agestyles/my-account",
        "POST",
        name,
      );
      setMember((current) => current && { ...current, member: { ...current.member, ...saved } });
    },
    [request],
  );
  const closeOthers = useCallback(
    async (currentPassword: string, newPassword?: string) => {
      const { tokens } = await request<{ tokens: { member?: string; user?: string } }>(
        `/vendor/agestyles/my-account/${newPassword === undefined ? "sessions" : "password"}`,
        "POST",
        {
          current_password: currentPassword,
          ...(newPassword === undefined ? {} : { new_password: newPassword }),
          device_id: await thisDeviceId("vendor").catch(() => null),
        },
      );
      return renewAccess(tokens);
    },
    [request],
  );

  const login = useCallback(
    async (email: string, password: string, mode: LoginMode = "once") => {
      setLoading(true);
      setError("");
      try {
        // The same credentials may also open the marketplace administration (AG-32). Everything
        // that does not depend on another step runs at once: from Cuba every round trip counts.
        // The buyer actor (the Tienda inside Negocio) is paired in the background; the stores
        // are listed as soon as the team session exists.
        await forgetAccess();
        await forgetOffline();
        let choices: Seller[] = [];
        const [business, isAdmin] = await Promise.all([
          loginBusinessActor(email, password, sdk).then(
            async () => {
              choices = await reloadSellers();
              return null;
            },
            (cause: unknown) => cause ?? new Error("member sign-in failed"),
          ),
          loginAdmin(email, password).catch(() => false),
        ]);
        if (business && !isAdmin) {
          if ((business as { status?: number }).status !== 401) throw business;
          // A buyer account (or one migrated from the old catalog, AG-32) that has no team
          // or administration access yet gets a clear answer instead of «check your data».
          // A diagnostic check must never replace the independent buyer session.
          const buyer = await buyerSdk.client
            .fetch<{ token?: string }>("/auth/customer/emailpass", {
              method: "POST",
              body: { email, password },
            })
            .then(({ token }) => !!token)
            .catch(async (cause: unknown) => {
              if ((cause as { status?: number } | null)?.status !== 401) throw cause;
              const legacy = await buyerSdk.client
                .fetch<{ migrated: boolean }>("/store/agestyles/legacy-login", {
                  method: "POST",
                  body: { email, password },
                })
                .catch(() => ({ migrated: false }));
              return legacy.migrated;
            });
          if (buyer) throw new Error("NO_STAFF_ACCESS");
          throw business;
        }
        // The password is right but there is nothing to open: say it instead of staying the same.
        if (!choices.length) await sdk.client.clearToken();
        if (!choices.length && !isAdmin) {
          throw new Error("NO_STAFF_ACCESS");
        }
        try {
          await rememberAccess(mode);
        } catch {
          await forgetAccess().catch(() => undefined);
          await logoutAdmin();
          setSellers([]);
          throw Error("REMEMBER_FAILED");
        }
        if (!business) void pairBuyerActor(email, password, buyerSdk);
        setSeller(null);
        setMember(null);
        setSessionUnreachable(false);
        if (business) {
          // Administrator without a store: only the administration section is available.
          setSellers([]);
          setReady(true);
          return;
        }
        setReady(true);
        if (choices.length === 1 && !isStoreBlocked(choices[0])) await selectSeller(choices[0]);
      } catch (cause) {
        setError(
          cause instanceof Error && cause.message === "NO_STAFF_ACCESS"
            ? "Tu cuenta existe, pero no tiene ninguna tienda abierta ni acceso a la administración. Si AgeStyles cerró tu tienda o te falta el acceso, escribe a la administración."
            : "No se pudo iniciar sesión.",
        );
        throw cause;
      } finally {
        setLoading(false);
      }
    },
    [loginAdmin, logoutAdmin, reloadSellers, selectSeller],
  );

  /** True when the server answered, whatever it said about the session. */
  const restore = useCallback(async () => {
    // Without a saved session there is nothing to ask for (AG-159).
    let choices: Seller[];
    try {
      if (!(await sdk.client.getToken())) {
        setSessionUnreachable(false);
        setSeller(null);
        setMember(null);
        return true;
      }
      // One request tells both whether the session is alive and which stores it has.
      choices = await withTimeout(reloadSellers(), 20_000);
      // Signed out while it was being asked.
      if (!(await sdk.client.getToken())) {
        setSellers([]);
        return true;
      }
    } catch (cause) {
      // Only the server closes a session: without connection it is still open (AG-196).
      if (!isRejected(cause)) {
        const last = await readOfflineSession<OfflineSession>();
        const owner = last?.seller?.id &&
          last.member?.member?.id && {
            seller_id: last.seller.id,
            member_id: last.member.member.id,
          };
        // To sell or to read the open orders (AG-251).
        const prepared = owner && ((await readCopy(owner)) ?? (await readOrdersCopy(owner)));
        setOfflineSession(prepared ? last : null);
        setSessionUnreachable(true);
        return false;
      }
      await sdk.client.clearToken();
      await forgetOffline();
      setSeller(null);
      setMember(null);
      setError(sessionOver(cause));
      setSessionUnreachable(false);
      return true;
    }
    // Reopen the last store (or the only one) before the screens ask for data, so a reload or a
    // direct link lands on the page instead of «Elige una tienda».
    const saved = await AsyncStorage.getItem(SELECTED_SELLER_KEY).catch(() => null);
    const choice =
      choices.find((entry) => entry.id === saved) ??
      (choices.length === 1 ? choices[0] : undefined);
    if (choice && !isStoreBlocked(choice)) {
      try {
        await selectSeller(choice);
      } catch (cause) {
        if (isNetworkError(cause) && openSeller.current) return false;
      }
    } else {
      setSeller(null);
      setMember(null);
    }
    setSessionUnreachable(false);
    return true;
  }, [reloadSellers, selectSeller]);

  useEffect(() => {
    void restore()
      .catch(() => false)
      .finally(() => setReady(true));
  }, [restore]);

  const unreachable = !seller && !admin && (sessionUnreachable || adminUnreachable);
  // Selling with the copy of this phone; the session still has to be checked.
  const openedOffline = !!seller && sessionUnreachable;
  const openOffline = useMemo(
    () =>
      offlineSession
        ? () => {
            setSeller(offlineSession.seller);
            setMember(offlineSession.member);
            setOffline(true);
          }
        : null,
    [offlineSession],
  );
  const retrySession = useCallback(async () => {
    await Promise.all([restore(), refreshAdmin()]);
  }, [refreshAdmin, restore]);
  // It recovers by itself when the connection is back or the app is opened again.
  useEffect(() => {
    if (!unreachable && !openedOffline) return;
    const stop = keepTrying(async () => {
      await retrySession();
      // Once recovered `unreachable` turns false and this effect stops.
      return false;
    });
    const opened = AppState.addEventListener("change", (state) => {
      if (state === "active") void retrySession();
    });
    return () => {
      stop();
      opened.remove();
    };
  }, [openedOffline, retrySession, unreachable]);

  // The notice of a dropped connection goes away by itself too.
  useEffect(() => (offline ? keepTrying(checkConnection) : undefined), [checkConnection, offline]);

  const value = useMemo(
    () => ({
      ready,
      unreachable,
      retrySession,
      openOffline,
      loading,
      error,
      sellers,
      seller,
      member,
      login,
      logout,
      saveName,
      closeOthers,
      selectSeller,
      openManaged,
      leaveManaged,
      requestFor,
      request,
      requestText,
      requestImage,
      upload,
      uploadFile,
      privateFile,
      reloadSellers,
      offline,
      checkConnection,
    }),
    [
      openOffline,
      ready,
      unreachable,
      retrySession,
      loading,
      error,
      sellers,
      seller,
      member,
      login,
      logout,
      saveName,
      closeOthers,
      selectSeller,
      openManaged,
      leaveManaged,
      requestFor,
      request,
      requestText,
      requestImage,
      upload,
      uploadFile,
      privateFile,
      reloadSellers,
      offline,
      checkConnection,
    ],
  );

  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

export function useBusiness() {
  const context = useContext(BusinessContext);
  if (!context) throw new Error("useBusiness debe usarse dentro de BusinessProvider.");
  return context;
}
