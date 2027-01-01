import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { notificationsService, notifySafely } from "./notifications";
import { administratorExists } from "./people";
import { businessToken, cutSessions } from "./business-sessions";

/** «Mi cuenta» of who works in a store (AG-257): its name, its password and its other sessions. */
type Identity = {
  id: string;
  app_metadata?: Record<string, unknown> | null;
  provider_identities?: {
    provider: string;
    entity_id: string;
    user_metadata?: Record<string, unknown> | null;
  }[];
};
type AuthModule = {
  retrieveAuthIdentity(id: string, config: { relations: string[] }): Promise<Identity>;
  listAuthMfa(filters: object, config: object): Promise<unknown[]>;
  authenticate(
    provider: string,
    data: { body: Record<string, unknown> },
  ): Promise<{ success: boolean; authIdentity?: { id: string } }>;
  updateProvider(
    provider: string,
    data: { entity_id: string; password: string },
  ): Promise<{ success: boolean }>;
};

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
const MAX_FAILURES = 5;
const FAILURES_TTL = 15 * 60;

const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);

export function parseName(body: unknown) {
  const { first_name, last_name } = (body ?? {}) as Record<string, unknown>;
  const clean = (value: unknown) =>
    typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  const first = clean(first_name);
  const last = clean(last_name);
  if (!first) throw invalid("Escribe tu nombre.");
  if (first.length > 60 || last.length > 60)
    throw invalid("El nombre y los apellidos admiten como máximo 60 caracteres cada uno.");
  return { first_name: first, last_name: last || null };
}

/**
 * Who is asking, once the password has been checked. The token alone is not enough: with a phone
 * left open, anyone could keep the account.
 */
async function confirmed(
  req: AuthenticatedMedusaRequest,
  password: unknown,
  actor: "member" | "customer" = "member",
) {
  const expired = new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en tu cuenta.");
  const { actor_id: actorId, auth_identity_id: identityId, actor_type } = req.auth_context ?? {};
  if (!actorId || !identityId || actor_type !== actor) throw expired;
  if (typeof password !== "string" || !password || password.length > MAX_PASSWORD)
    throw invalid("Escribe tu contraseña actual.");

  const cache = req.scope.resolve(Modules.CACHE);
  const failuresKey = `${actor === "member" ? "negocio" : "tienda"}-password-failures:${identityId}`;
  const failures = (await cache.get<number>(failuresKey)) ?? 0;
  if (failures >= MAX_FAILURES)
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Demasiados intentos. Espera 15 minutos o recupera la contraseña por correo.",
    );

  const auth = req.scope.resolve(Modules.AUTH) as unknown as AuthModule;
  const identity = await auth.retrieveAuthIdentity(identityId, {
    relations: ["provider_identities"],
  });
  const provider = identity.provider_identities?.find((row) => row.provider === "emailpass");
  if (!provider || identity.app_metadata?.[`${actor}_id`] !== actorId) throw expired;
  const checked = await auth.authenticate("emailpass", {
    body: { email: provider.entity_id, password },
  });
  if (!checked.success || checked.authIdentity?.id !== identity.id) {
    await cache.set(failuresKey, failures + 1, FAILURES_TTL);
    // Not a 401: the app would take it for an expired session and close it.
    throw invalid("La contraseña actual no es correcta.");
  }
  await cache.invalidate(failuresKey);
  return { auth, identity, provider, actorId };
}

/** The closed phones stop receiving the notices too; the one that asks keeps them. */
async function silenceOthers(
  req: AuthenticatedMedusaRequest,
  actor: { actor_type: "member" | "customer"; actor_id: string },
) {
  const keep = (req.body as { device_id?: unknown } | undefined)?.device_id;
  await notifySafely("close other devices", async () => {
    const service = notificationsService(req.scope);
    const devices = await service.activeDevices(actor);
    for (const { id } of devices) if (id !== keep) await service.revokeDevice(id);
  });
}

type Confirmed = Awaited<ReturnType<typeof confirmed>>;

/** Same as with the remembered devices: a login with a second step must take it again. */
const needsSecondStep = async (auth: AuthModule, identityId: string) =>
  (
    await auth.listAuthMfa(
      { auth_identity_id: identityId, status: "enabled" },
      { select: ["id"] },
    )
  ).length > 0;

/**
 * Ends every session of this login and opens new ones for the device that asked, for each part of
 * Negocio its password opens.
 */
async function onlyHere(
  req: AuthenticatedMedusaRequest,
  { auth, identity, provider, actorId }: Confirmed,
) {
  const secondStep = await needsSecondStep(auth, identity.id);
  await cutSessions(req.scope, identity.id);
  await silenceOthers(req, { actor_type: "member", actor_id: actorId });
  if (secondStep) return {};
  const claims = {
    identity: identity.id,
    metadata: identity.app_metadata,
    user: provider.user_metadata,
  };
  const userId = identity.app_metadata?.user_id;
  const admin = typeof userId === "string" && (await administratorExists(req.scope, userId));
  return {
    member: businessToken(req.scope, { ...claims, actor: "member", id: actorId }),
    ...(admin ? { user: businessToken(req.scope, { ...claims, actor: "user", id: userId }) } : {}),
  };
}

/** Checks both passwords and saves the new one. */
async function savePassword(req: AuthenticatedMedusaRequest, actor: "member" | "customer") {
  const { current_password, new_password } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof new_password !== "string" || new_password.length < MIN_PASSWORD)
    throw invalid(`La contraseña nueva debe tener al menos ${MIN_PASSWORD} caracteres.`);
  if (new_password.length > MAX_PASSWORD) throw invalid("La contraseña nueva es demasiado larga.");
  if (new_password === current_password)
    throw invalid("La contraseña nueva es igual que la actual.");
  const person = await confirmed(req, current_password, actor);
  // In the Tienda, closing the sessions of Negocio from here would leave a store without its till.
  if (actor === "customer" && worksInNegocio(person.identity))
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Con esta cuenta también entras en Negocio. Cambia la contraseña allí, en «Mi cuenta», o con «¿Olvidaste tu contraseña?».",
    );
  const { success } = await person.auth.updateProvider("emailpass", {
    entity_id: person.provider.entity_id,
    password: new_password,
  });
  if (!success)
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "No se pudo cambiar la contraseña. Sigue valiendo la de antes.",
    );
  return person;
}

const worksInNegocio = ({ app_metadata }: Identity) =>
  Boolean(app_metadata?.member_id || app_metadata?.user_id);

export async function changePassword(req: AuthenticatedMedusaRequest) {
  return onlyHere(req, await savePassword(req, "member"));
}

/**
 * The buyer's own password, from the account of the Tienda (AG-304). Every other session ends; the
 * device that asked goes on with the token it gets back (none if the login has a second step).
 */
export async function changeBuyerPassword(req: AuthenticatedMedusaRequest) {
  const { auth, identity, provider, actorId } = await savePassword(req, "customer");
  const secondStep = await needsSecondStep(auth, identity.id);
  await cutSessions(req.scope, identity.id, "tienda");
  await silenceOthers(req, { actor_type: "customer", actor_id: actorId });
  if (secondStep) return {};
  return {
    token: businessToken(req.scope, {
      actor: "customer",
      id: actorId,
      identity: identity.id,
      metadata: identity.app_metadata,
      user: provider.user_metadata,
    }),
  };
}

export async function closeOtherSessions(req: AuthenticatedMedusaRequest) {
  const { current_password } = (req.body ?? {}) as Record<string, unknown>;
  return onlyHere(req, await confirmed(req, current_password));
}
