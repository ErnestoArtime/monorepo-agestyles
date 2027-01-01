import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import {
  addSellerMemberWorkflow,
  createMemberInvitesWorkflow,
  removeSellerMemberWorkflow,
  updateMemberRoleWorkflow,
} from "@mercurjs/core/workflows";
import { businessToken } from "./business-sessions";
import { requireAdministrator } from "./codifiers";
import { isSellerId } from "./store-info";

/** Who runs each store, as the administration of the marketplace arranges it (AG-253). */
const ADMINISTRATION = "role_seller_administration";
/** On the membership an administrator gave itself, with the role it had before, if any. */
export const MANAGED_KEY = "agestyles_managed";
/** On the invitation of who will own a store created for somebody else. */
export const OWNER_INVITE_KEY = "agestyles_owner";

type Scope = Pick<MedusaContainer, "resolve">;
export type Membership = {
  id: string;
  seller_id: string;
  member_id: string;
  role_id: string | null;
  is_owner: boolean;
  metadata?: Record<string, unknown> | null;
};
type Invite = {
  id: string;
  seller_id: string;
  email: string;
  expires_at: string | Date;
  metadata?: Record<string, unknown> | null;
};
type SellerModule = {
  listSellerMembers(filters: Record<string, unknown>): Promise<Membership[]>;
  updateSellerMembers(input: Partial<Membership>[]): Promise<unknown>;
  upsertMembers(
    input: { email: string; first_name?: string | null; last_name?: string | null }[],
  ): Promise<{ id: string }[]>;
  listMemberInvites(
    filters: Record<string, unknown>,
    config?: { take?: number },
  ): Promise<Invite[]>;
  updateMemberInvites(input: { id: string; metadata: Record<string, unknown> }): Promise<unknown>;
  deleteMemberInvites(ids: string[]): Promise<void>;
};
type Identity = {
  id: string;
  app_metadata: Record<string, unknown> | null;
  provider_identities?: {
    provider: string;
    entity_id: string;
    user_metadata?: Record<string, unknown> | null;
  }[];
};
type Auth = {
  retrieveAuthIdentity(id: string, config?: { relations: string[] }): Promise<Identity>;
  updateAuthIdentities(input: {
    id: string;
    app_metadata: Record<string, unknown>;
  }): Promise<unknown>;
};
export const teams = (scope: Scope) => scope.resolve<SellerModule>("seller");

/** The team account of this login, created the first time. Never makes anybody an owner. */
export async function memberOf(
  scope: Scope,
  account: { id: string; app_metadata: Record<string, unknown> | null },
  person: { email: string; first_name?: string | null; last_name?: string | null },
): Promise<string> {
  const current = account.app_metadata?.member_id;
  if (typeof current === "string" && current) return current;
  const [member] = await teams(scope).upsertMembers([
    { email: person.email, first_name: person.first_name, last_name: person.last_name },
  ]);
  await (scope.resolve(Modules.AUTH) as unknown as Auth).updateAuthIdentities({
    id: account.id,
    app_metadata: { ...(account.app_metadata ?? {}), member_id: member.id },
  });
  return member.id;
}

async function manager(req: AuthenticatedMedusaRequest) {
  requireAdministrator(req);
  const sellerId = req.params.id;
  if (!isSellerId(sellerId))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Esa tienda no existe.");
  const identity = await (req.scope.resolve(Modules.AUTH) as unknown as Auth).retrieveAuthIdentity(
    req.auth_context.auth_identity_id,
    { relations: ["provider_identities"] },
  );
  const login = identity.provider_identities?.find(({ provider }) => provider === "emailpass");
  if (!login || identity.app_metadata?.user_id !== req.auth_context.actor_id)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en la administración.");
  return { sellerId, identity, login };
}

const alone = <T>(scope: Scope, sellerId: string, work: () => Promise<T>) =>
  scope.resolve(Modules.LOCKING).execute(`agestyles-store-team:${sellerId}`, work, { timeout: 15 });

/**
 * «Gestionar esta tienda»: the administrator joins its team as «Administración», in plain sight,
 * and gets a session of Negocio for its own account. It only ever acts on who asks for it.
 */
export async function manageStore(req: AuthenticatedMedusaRequest) {
  const { sellerId, identity, login } = await manager(req);
  const { scope } = req;
  const { data } = await scope.resolve("query").graph({
    entity: "seller",
    fields: ["id", "status"],
    filters: { id: sellerId },
  });
  const status = data[0]?.status;
  if (!status) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
  if (status === "terminated")
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Esta tienda está cerrada. Reábrela antes de gestionarla.",
    );
  const { data: users } = await scope.resolve("query").graph({
    entity: "user",
    fields: ["first_name", "last_name"],
    filters: { id: req.auth_context.actor_id },
  });
  const memberId = await alone(scope, sellerId, async () => {
    const id = await memberOf(scope, identity, {
      email: login.entity_id,
      first_name: users[0]?.first_name,
      last_name: users[0]?.last_name,
    });
    const service = teams(scope);
    const find = async () =>
      (await service.listSellerMembers({ seller_id: sellerId, member_id: id }))[0];
    const current = await find();
    if (current?.is_owner || current?.role_id === ADMINISTRATION) return id;
    if (current)
      await updateMemberRoleWorkflow(scope).run({
        input: { seller_member_id: current.id, role_id: ADMINISTRATION },
      });
    else
      await addSellerMemberWorkflow(scope).run({
        input: { seller_id: sellerId, member_id: id, role_id: ADMINISTRATION },
      });
    const joined = await find();
    await service.updateSellerMembers([
      { id: joined.id, metadata: { [MANAGED_KEY]: { role_id: current?.role_id ?? null } } },
    ]);
    return id;
  });
  return {
    managed: true,
    status,
    token: businessToken(scope, {
      actor: "member",
      id: memberId,
      identity: identity.id,
      metadata: { ...(identity.app_metadata ?? {}), member_id: memberId },
      user: login.user_metadata,
    }),
  };
}

/** Out of the team, or back to the role it had before «Gestionar esta tienda». */
async function leave(scope: MedusaContainer, membership: Membership) {
  const before = membership.metadata?.[MANAGED_KEY] as { role_id?: string | null } | undefined;
  if (before?.role_id) {
    await updateMemberRoleWorkflow(scope).run({
      input: { seller_member_id: membership.id, role_id: before.role_id },
    });
    await teams(scope).updateSellerMembers([
      { id: membership.id, metadata: { [MANAGED_KEY]: "" } },
    ]);
  } else
    await removeSellerMemberWorkflow(scope).run({
      input: { seller_member_id: membership.id, seller_id: membership.seller_id },
    });
}

export async function stopManaging(req: AuthenticatedMedusaRequest) {
  const { sellerId, identity } = await manager(req);
  const memberId = identity.app_metadata?.member_id;
  if (typeof memberId === "string")
    await alone(req.scope, sellerId, async () => {
      const [membership] = await teams(req.scope).listSellerMembers({
        seller_id: sellerId,
        member_id: memberId,
      });
      if (!membership) return;
      if (membership.is_owner)
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Eres propietario de esta tienda. Haz propietaria a otra persona antes de dejarla.",
        );
      await leave(req.scope, membership);
    });
  return { managed: false };
}

/** Who stops being an administrator also leaves the stores it only managed as one. */
export async function leaveManagedStores(scope: MedusaContainer, memberId: unknown) {
  if (typeof memberId !== "string" || !memberId) return;
  for (const membership of await teams(scope).listSellerMembers({ member_id: memberId }))
    if (membership.metadata?.[MANAGED_KEY] && !membership.is_owner) await leave(scope, membership);
}

/** One owner per store: whoever was before keeps running it as «Administración». */
export async function makeOwner(scope: MedusaContainer, sellerId: string, membershipId: string) {
  return alone(scope, sellerId, async () => {
    const members = await teams(scope).listSellerMembers({ seller_id: sellerId });
    const chosen = members.find(({ id }) => id === membershipId);
    if (!chosen)
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa persona ya no está en la tienda.");
    if (chosen.is_owner) return false;
    await teams(scope).updateSellerMembers([
      {
        id: chosen.id,
        is_owner: true,
        role_id: ADMINISTRATION,
        metadata: { ...(chosen.metadata ?? {}), [MANAGED_KEY]: "" },
      },
      ...members
        .filter(({ is_owner }) => is_owner)
        .map(({ id }) => ({ id, is_owner: false, role_id: ADMINISTRATION })),
    ]);
    // The store has an owner now: the invitation to be it no longer stands.
    await withdrawOwnerInvites(scope, sellerId);
    return true;
  });
}

async function withdrawOwnerInvites(scope: Scope, sellerId: string, email?: string) {
  const invites = await teams(scope).listMemberInvites({ seller_id: sellerId, accepted: false });
  const old = invites.filter(
    (invite) => invite.metadata?.[OWNER_INVITE_KEY] || invite.email === email,
  );
  if (old.length) await teams(scope).deleteMemberInvites(old.map(({ id }) => id));
}

/** Marks the invitation Mercur made for the owner when it created the store. */
export async function markOwnerInvite(scope: Scope, sellerId: string, email: string) {
  const [invite] = await teams(scope).listMemberInvites({
    seller_id: sellerId,
    email,
    accepted: false,
  });
  if (invite)
    await teams(scope).updateMemberInvites({
      id: invite.id,
      metadata: { [OWNER_INVITE_KEY]: true },
    });
}

/** Invites again, or somebody else, to own a store that has nobody yet. */
export async function inviteOwner(scope: MedusaContainer, sellerId: string, email: string) {
  return alone(scope, sellerId, async () => {
    if ((await teams(scope).listSellerMembers({ seller_id: sellerId, is_owner: true })).length)
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "La tienda ya tiene propietario. Para cambiarlo, usa «Hacer propietario» en su equipo.",
      );
    await withdrawOwnerInvites(scope, sellerId, email);
    const { result } = await createMemberInvitesWorkflow(scope).run({
      input: [{ seller_id: sellerId, email, role_id: ADMINISTRATION }],
    });
    await markOwnerInvite(scope, sellerId, email);
    const base = process.env.AGESTYLES_BUSINESS_WEB_URL?.trim().replace(/\/+$/, "");
    const token = (result as { token?: string }[])[0]?.token;
    return {
      link:
        base?.startsWith("https://") && token
          ? `${base}/aceptar-equipo?${new URLSearchParams({ token })}`
          : null,
    };
  });
}

/**
 * Mercur makes an owner of whoever accepts first in a store without one. Only the person the
 * administration invited to own it, or the first administrator when nobody was, may be it.
 */
export function wronglyOwner(
  invite: { role_id: string; metadata?: Record<string, unknown> | null },
  pendingOwnerInvite: boolean,
) {
  if (invite.metadata?.[OWNER_INVITE_KEY]) return false;
  return invite.role_id !== ADMINISTRATION || pendingOwnerInvite;
}
