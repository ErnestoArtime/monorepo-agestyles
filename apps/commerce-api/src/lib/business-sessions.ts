import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils";

/**
 * Sessions of Negocio and its administration that can be ended from another device (AG-257). A
 * token lasts a day and nothing could stop it before; now each login may have a moment before
 * which its tokens and its remembered devices are no longer accepted.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Actor = "member" | "user" | "customer";

/** Negocio and the Tienda are closed apart, each from its own account page. */
type Place = "negocio" | "tienda";
const key = (identity: string, place: Place) => `${place}-session-cut:${identity}`;
/** A little longer than a remembered device, the last thing that could come back. */
const TTL = 31 * 24 * 3600;

const seconds = () => Math.floor(Date.now() / 1000);

/** Everything opened before now, on any device, stops being accepted. */
export async function cutSessions(scope: Scope, identity: string, place: Place = "negocio") {
  const at = seconds();
  await scope.resolve(Modules.CACHE).set(key(identity, place), { at }, TTL);
  return at;
}

/** Whether something opened at `openedAt` (seconds) was ended from another device. */
export async function sessionEnded(
  scope: Scope,
  identity: string,
  openedAt: unknown,
  place: Place = "negocio",
) {
  const cut = await scope.resolve(Modules.CACHE).get<{ at?: number }>(key(identity, place));
  return Boolean(cut?.at) && !(typeof openedAt === "number" && openedAt >= cut!.at!);
}

/** A token of a day for this login, as Medusa makes them. */
export function businessToken(
  scope: Scope,
  claims: {
    actor: Actor;
    id: string;
    identity: string;
    metadata?: Record<string, unknown> | null;
    user?: Record<string, unknown> | null;
    /** Made from a remembered device: it cannot remember another one. */
    renewed?: true;
  },
) {
  const { http } = scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig;
  return generateJwtToken(
    {
      actor_type: claims.actor,
      actor_id: claims.id,
      auth_identity_id: claims.identity,
      auth_provider: "emailpass",
      app_metadata: claims.metadata ?? {},
      user_metadata: claims.user ?? {},
      mfa_enabled: false,
      mfa_challenge_completed_at: null,
      ...(claims.renewed ? { renewed: true } : {}),
    },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn, jwtOptions: http.jwtOptions },
  );
}

/** Refuses a session ended from another device. Goes after the one that reads the token. */
export async function openSessionGate(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const auth = (req as Partial<AuthenticatedMedusaRequest>).auth_context as
    { auth_identity_id?: string; iat?: number } | undefined;
  if (!auth?.auth_identity_id) return next();
  // Without Redis nothing else works either: the token keeps its own end, in a day.
  const ended = await sessionEnded(req.scope, auth.auth_identity_id, auth.iat).catch(() => false);
  if (ended) {
    res.status(401).json({ message: "Esta sesión se cerró desde otro dispositivo." });
    return;
  }
  next();
}

/**
 * A buyer's session closed from another device (AG-304) is the same as none: the public routes go
 * on as for a guest and the ones of the account answer 401 by themselves. Goes before the routes'
 * own authentication, which reads the header again.
 */
export async function endedBuyerSession(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const asked = req as Partial<AuthenticatedMedusaRequest>;
  const auth = asked.auth_context as { auth_identity_id?: string; iat?: number } | undefined;
  if (
    auth?.auth_identity_id &&
    (await sessionEnded(req.scope, auth.auth_identity_id, auth.iat, "tienda").catch(() => false))
  ) {
    delete asked.auth_context;
    delete req.headers.authorization;
  }
  next();
}
