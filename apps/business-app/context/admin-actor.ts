import Medusa from "@medusajs/js-sdk";
import { actorStorage, adminBaseUrl } from "./device-access";

/**
 * Marketplace administration (AG-32): the `user` actor of Medusa, kept apart from the store
 * member and the customer (ADR-002). It talks to the admin gateway, which only forwards the
 * admin routes Negocio's screens use.
 */
const storage = actorStorage("user");
export const adminSdk: any = new Medusa({
  baseUrl: adminBaseUrl(),
  auth: { type: "jwt", jwtTokenStorageMethod: "custom", storage },
});

export type AdminUser = {
  id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
};

/** Whether the server rejected the session, instead of not answering. */
export const isRejected = (cause: unknown) => (cause as { status?: number } | null)?.status === 401;

/** Signs in as administrator; false when this person has no administrator account. */
export async function loginAdminActor(email: string, password: string): Promise<boolean> {
  try {
    const token = await adminSdk.auth.login("user", "emailpass", { email, password });
    return typeof token === "string";
  } catch {
    return false;
  }
}

/** Null without a session or with a rejected one; fails when the server could not be asked. */
export async function currentAdmin(): Promise<AdminUser | null> {
  if (!(await adminSdk.client.getToken())) return null;
  try {
    const result = await adminSdk.client.fetch("/admin/users/me");
    return (result?.user ?? null) as AdminUser | null;
  } catch (cause) {
    if (!isRejected(cause)) throw cause;
    await adminSdk.client.clearToken();
    return null;
  }
}

export async function logoutAdminActor() {
  try {
    await adminSdk.auth.logout();
  } catch {
    // Already signed out.
  }
}

/** Accepts an administrator invitation: creates the identity, accepts, then signs in. */
export async function acceptAdminInvite(input: {
  token: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}) {
  const registration = await adminSdk.auth.register("user", "emailpass", {
    email: input.email,
    password: input.password,
  });
  await adminSdk.client.fetch(`/admin/invites/accept?token=${encodeURIComponent(input.token)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${registration}` },
    body: { first_name: input.firstName, last_name: input.lastName },
  });
  return loginAdminActor(input.email, input.password);
}
