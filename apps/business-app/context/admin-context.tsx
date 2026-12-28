import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  adminSdk,
  currentAdmin,
  isRejected,
  loginAdminActor,
  logoutAdminActor,
  type AdminUser,
} from "./admin-actor";
import { adminBaseUrl } from "./device-access";
import type { PrivateFile } from "../lib/private-file";

type AdminContextValue = {
  /** The signed-in marketplace administrator, or null. */
  admin: AdminUser | null;
  adminReady: boolean;
  /** There is a saved session but the server could not be asked about it (AG-196). */
  adminUnreachable: boolean;
  /** Tries the same credentials as administrator; false when there is no such account. */
  loginAdmin: (email: string, password: string) => Promise<boolean>;
  logoutAdmin: () => Promise<void>;
  refreshAdmin: () => Promise<void>;
  adminRequest: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  /** Multipart upload to `/admin/uploads` (home banners, AG-34). */
  adminUpload: (form: FormData) => Promise<{ files: { id: string; url: string }[] }>;
  /** A private file, to download with the administration's session (AG-223). */
  adminFile: (path: string) => Promise<PrivateFile>;
};

const AdminContext = createContext<AdminContextValue | null>(null);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [adminReady, setAdminReady] = useState(false);
  const [adminUnreachable, setAdminUnreachable] = useState(false);

  const refreshAdmin = useCallback(async () => {
    try {
      setAdmin(await currentAdmin());
      setAdminUnreachable(false);
    } catch {
      setAdminUnreachable(true);
    }
  }, []);

  useEffect(() => {
    void refreshAdmin().finally(() => setAdminReady(true));
  }, [refreshAdmin]);

  const loginAdmin = useCallback(async (email: string, password: string) => {
    if (!(await loginAdminActor(email, password))) {
      setAdmin(null);
      return false;
    }
    const user = await currentAdmin();
    setAdmin(user);
    setAdminUnreachable(false);
    return Boolean(user);
  }, []);

  const logoutAdmin = useCallback(async () => {
    await logoutAdminActor();
    setAdmin(null);
    setAdminUnreachable(false);
  }, []);

  const adminRequest = useCallback(
    async <T,>(path: string, method = "GET", body?: unknown) => {
      try {
        const result = await adminSdk.client.fetch(path, {
          method,
          ...(body === undefined ? {} : { body }),
        });
        return (result?.data ?? result) as T;
      } catch (cause) {
        // A session that ended while the app was open: the screens ask to sign in again (AG-196).
        if (isRejected(cause)) void refreshAdmin();
        throw cause;
      }
    },
    [refreshAdmin],
  );

  const adminUpload = useCallback(async (form: FormData) => {
    // A null content-type lets the runtime set the multipart boundary.
    const result = await adminSdk.client.fetch("/admin/uploads", {
      method: "POST",
      body: form,
      headers: { "content-type": null },
    });
    return ((result as any)?.data ?? result) as { files: { id: string; url: string }[] };
  }, []);

  const adminFile = useCallback(
    async (path: string) => ({
      url: adminBaseUrl().replace(/\/+$/, "") + path,
      headers: { authorization: `Bearer ${await adminSdk.client.getToken()}` },
    }),
    [],
  );

  const value = useMemo(
    () => ({
      admin,
      adminReady,
      adminUnreachable,
      loginAdmin,
      logoutAdmin,
      refreshAdmin,
      adminRequest,
      adminUpload,
      adminFile,
    }),
    [
      admin,
      adminReady,
      adminUnreachable,
      loginAdmin,
      logoutAdmin,
      refreshAdmin,
      adminRequest,
      adminUpload,
      adminFile,
    ],
  );
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin needs an AdminProvider.");
  return value;
}
