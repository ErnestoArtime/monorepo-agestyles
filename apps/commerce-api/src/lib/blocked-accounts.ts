import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { generateResetPasswordTokenWorkflow } from "@medusajs/medusa/core-flows";
import { cutSessions } from "./business-sessions";
import { notificationsService, notifySafely } from "./notifications";

/**
 * Accounts the administration has blocked (AG-253). The mark lives in the login itself, so it
 * covers the Tienda, Negocio and the administration, which share the password.
 */
export const BLOCK_KEY = "agestyles_blocked";
export type AccountBlock = { reason: string; at: string; by: string };

type Scope = Pick<MedusaContainer, "resolve">;
type Identity = { id: string; app_metadata: Record<string, unknown> | null };
type Auth = {
  listProviderIdentities(filters: {
    provider: string;
    entity_id: string;
  }): Promise<{ auth_identity_id: string }[]>;
  listAuthIdentities(filters: { id: string }): Promise<Identity[]>;
  updateAuthIdentities(input: Identity): Promise<unknown>;
  authenticate(
    provider: string,
    data: { body: Record<string, unknown> },
  ): Promise<{ success: boolean }>;
};
const authOf = (scope: Scope) => scope.resolve(Modules.AUTH) as unknown as Auth;

export const readBlock = (metadata: Record<string, unknown> | null | undefined) =>
  (metadata?.[BLOCK_KEY] as AccountBlock | null | undefined) ?? null;

export async function identityByEmail(scope: Scope, email: string): Promise<Identity | null> {
  const [provider] = await authOf(scope).listProviderIdentities({
    provider: "emailpass",
    entity_id: email,
  });
  return provider ? identityById(scope, provider.auth_identity_id) : null;
}

async function identityById(scope: Scope, id: string): Promise<Identity | null> {
  return (await authOf(scope).listAuthIdentities({ id }))[0] ?? null;
}

export async function identityBlocked(scope: Scope, id: string | undefined) {
  return Boolean(id && readBlock((await identityById(scope, id))?.app_metadata));
}

export const blockedMessage = ({ reason }: AccountBlock) =>
  `AgeStyles ha bloqueado esta cuenta. Motivo: ${reason.replace(/\.$/, "")}. Escríbenos si crees que es un error.`;

/** Marks the account and ends its sessions on every device. */
export async function blockAccount(scope: Scope, account: Identity, reason: string, by: string) {
  await authOf(scope).updateAuthIdentities({
    id: account.id,
    app_metadata: {
      ...(account.app_metadata ?? {}),
      [BLOCK_KEY]: { reason, by, at: new Date().toISOString() } satisfies AccountBlock,
    },
  });
  await cutSessions(scope, account.id);
  await notifySafely("blocked account devices", async () => {
    const service = notificationsService(scope);
    for (const [type, key] of [
      ["member", "member_id"],
      ["user", "user_id"],
      ["customer", "customer_id"],
    ] as const) {
      const id = account.app_metadata?.[key];
      if (typeof id !== "string") continue;
      for (const device of await service.activeDevices({ actor_type: type, actor_id: id }))
        await service.revokeDevice(device.id);
    }
  });
}

export async function unblockAccount(scope: Scope, account: Identity) {
  await authOf(scope).updateAuthIdentities({
    id: account.id,
    app_metadata: { ...(account.app_metadata ?? {}), [BLOCK_KEY]: null },
  });
}

/**
 * Before signing in. Only with the right password is the person told of the block: with a wrong
 * one the answer is the usual one, so nobody finds out about somebody else's account.
 */
export async function blockedLoginGate(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
    if (req.params.auth_provider !== "emailpass" || typeof body.email !== "string") return next();
    const block = readBlock((await identityByEmail(req.scope, body.email))?.app_metadata);
    if (!block) return next();
    const { success } = await authOf(req.scope).authenticate("emailpass", {
      body: body as Record<string, unknown>,
    });
    if (!success) return next();
    res.status(403).json({ type: "not_allowed", code: "blocked", message: blockedMessage(block) });
  } catch (error) {
    next(error);
  }
}

/** A blocked person cannot order with that email either, even without signing in. */
export async function assertBuyerNotBlocked(scope: Scope, email: string | null | undefined) {
  if (!email) return;
  if (readBlock((await identityByEmail(scope, email.trim().toLowerCase()))?.app_metadata))
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Esta cuenta no puede hacer pedidos. Escribe a AgeStyles.",
    );
}

/** The same email the person gets from «¿Olvidaste tu contraseña?». */
export async function sendPasswordLink(scope: MedusaContainer, email: string, account: Identity) {
  const { http } = scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig;
  await generateResetPasswordTokenWorkflow(scope).run({
    input: {
      entityId: email,
      // Who works in a store or in the administration changes it in Negocio.
      actorType:
        account.app_metadata?.member_id || account.app_metadata?.user_id ? "member" : "customer",
      provider: "emailpass",
      secret: http.jwtSecret!,
      jwtOptions: http.jwtOptions,
    },
  });
}
