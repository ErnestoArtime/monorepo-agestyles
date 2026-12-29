import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { createHash, randomBytes } from "node:crypto";
import { businessToken, sessionEnded } from "../../../../lib/business-sessions";

type Grant = {
  actor: "user" | "member";
  id: string;
  identity: string;
  version: string;
  proof: string;
  /** When its password was typed, in seconds; without it, before AG-257. */
  at?: number;
};
const random = () => randomBytes(32).toString("hex");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const valid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const ttl = 30 * 24 * 3600;

/** Re-read the identity and access on each renewal. Never persist a password or a JWT in Redis. */
async function account(req: AuthenticatedMedusaRequest, g: Grant) {
  const auth = req.scope.resolve(Modules.AUTH);
  const [identity] = await auth.listAuthIdentities(
    { id: [g.identity] },
    { relations: ["provider_identities"] },
  );
  const provider = identity?.provider_identities?.find((p) => p.provider === "emailpass");
  if (
    !provider ||
    !("updated_at" in provider) ||
    !provider.updated_at ||
    identity.app_metadata?.[g.actor + "_id"] !== g.id
  )
    return null;
  const changedAt = new Date(provider.updated_at as Date).getTime();
  const version = provider.id + ":" + changedAt;
  if (g.version && g.version !== version) return null;
  if (
    (
      await auth.listAuthMfa(
        { auth_identity_id: g.identity, status: "enabled" },
        { select: ["id"] },
      )
    ).length
  )
    return null;
  const { data } = await req.scope
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph(
      g.actor === "user"
        ? { entity: "user", fields: ["id"], filters: { id: g.id } }
        : { entity: "seller_member", fields: ["id"], filters: { member_id: g.id } },
    );
  if (!data.length) return null;
  // Closed from another device in «Mi cuenta» (AG-257).
  if (await sessionEnded(req.scope, g.identity, g.at)) return null;
  return {
    version,
    changedAt,
    metadata: identity.app_metadata,
    user: provider.user_metadata ?? {},
  };
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store");
  const { actor, action } = req.params;
  const deny = () => res.status(401).json({ message: "Inicia sesión de nuevo." });
  if (actor !== "member" && actor !== "user") return deny();
  const cache = req.scope.resolve(Modules.CACHE);
  const prefix = "negocio-session:" + actor + ":";
  if (action === "start") {
    const c = req.auth_context as typeof req.auth_context & { iat?: number; renewed?: boolean };
    if (
      !c?.actor_id ||
      !c.auth_identity_id ||
      c.actor_type !== actor ||
      c.auth_provider !== "emailpass" ||
      c.renewed ||
      !c.iat ||
      Date.now() / 1000 - c.iat > 300
    )
      return deny();
    const device = random(),
      proof = random();
    const grant: Grant = {
      actor,
      id: c.actor_id,
      identity: c.auth_identity_id,
      version: "",
      proof: digest(proof),
      at: c.iat,
    };
    const current = await account(req, grant);
    if (!current || current.changedAt > (c.iat + 1) * 1000) return deny();
    grant.version = current.version;
    await cache.set(prefix + digest(device), grant, ttl);
    return res.json({ device, proof });
  }
  const { device, proof } = (req.body ?? {}) as Record<string, unknown>;
  if (!valid(device) || !valid(proof) || !["renew", "end"].includes(action)) return deny();
  const key = prefix + digest(device);
  return req.scope.resolve(Modules.LOCKING).execute(
    "lock:" + key,
    async () => {
      const grant = await cache.get<Grant>(key);
      if (!grant || grant.actor !== actor || grant.proof !== digest(proof)) return deny();
      if (action === "end") {
        await cache.invalidate(key);
        return res.json({ ok: true });
      }
      const current = await account(req, grant);
      if (!current) {
        await cache.invalidate(key);
        return deny();
      }
      const token = businessToken(req.scope, {
        actor,
        id: grant.id,
        identity: grant.identity,
        metadata: current.metadata,
        user: current.user,
        renewed: true,
      });
      const next = random();
      await cache.set(key, { ...grant, proof: digest(next) }, ttl);
      return res.json({ token, proof: next });
    },
    { timeout: 10 },
  );
}
