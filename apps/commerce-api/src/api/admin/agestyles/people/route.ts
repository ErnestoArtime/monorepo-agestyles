import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { z } from "zod";
import { createUsersWorkflow, removeUserAccountWorkflow } from "@medusajs/medusa/core-flows";
import {
  addSellerMemberWorkflow,
  removeSellerMemberWorkflow,
  updateMemberRoleWorkflow,
} from "@mercurjs/core/workflows";
import {
  blockAccount,
  readBlock,
  sendPasswordLink,
  unblockAccount,
} from "../../../../lib/blocked-accounts";
import { requireAdministrator } from "../../../../lib/codifiers";
import { notifySafely, notifySellerMembers } from "../../../../lib/notifications";
import { leaveManagedStores, makeOwner, memberOf } from "../../../../lib/store-membership";
import {
  blockProblem,
  mergePeople,
  parsePeopleAction,
  PeopleError,
  type CustomerRow,
  type SellerMemberRow,
  type UserRow,
} from "../../../../lib/people";

type Query = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: { take?: number; skip?: number };
  }): Promise<{ data: Record<string, any>[] }>;
};
type Auth = {
  listProviderIdentities(
    filters: Record<string, unknown>,
    config?: Record<string, unknown>,
  ): Promise<
    {
      entity_id: string;
      auth_identity_id: string;
      auth_identity?: { app_metadata?: Record<string, unknown> | null } | null;
    }[]
  >;
  retrieveAuthIdentity(
    id: string,
  ): Promise<{ id: string; app_metadata: Record<string, unknown> | null }>;
  updateAuthIdentities(input: {
    id: string;
    app_metadata: Record<string, unknown>;
  }): Promise<unknown>;
};

async function loadPeople(scope: MedusaContainer) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Query;
  const auth = scope.resolve(Modules.AUTH) as unknown as Auth;
  const [customers, users, sellerMembers, identities] = await Promise.all([
    query.graph({
      entity: "customer",
      fields: ["id", "email", "first_name", "last_name", "created_at", "metadata"],
      pagination: { take: 2000 },
    }),
    query.graph({
      entity: "user",
      fields: ["id", "email", "first_name", "last_name", "created_at"],
      pagination: { take: 500 },
    }),
    query.graph({
      entity: "seller_member",
      fields: [
        "id",
        "is_owner",
        "role_id",
        "seller.id",
        "seller.name",
        "member.id",
        "member.email",
        "member.first_name",
        "member.last_name",
      ],
      pagination: { take: 2000 },
    }),
    auth.listProviderIdentities(
      { provider: "emailpass" },
      { take: 5000, relations: ["auth_identity"] },
    ),
  ]);
  return mergePeople({
    customers: customers.data as CustomerRow[],
    users: users.data as UserRow[],
    sellerMembers: sellerMembers.data as SellerMemberRow[],
    passwordEmails: identities.map((identity) => identity.entity_id),
    blocked: new Map(
      identities.flatMap(({ entity_id, auth_identity }) => {
        const block = readBlock(auth_identity?.app_metadata);
        return block ? [[entity_id.trim().toLowerCase(), block.reason]] : [];
      }),
    ),
  });
}

/** Administración → Usuarios: every account, merged by email, with its roles. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const people = await loadPeople(req.scope);
  res.json({ people, count: people.length });
}

/**
 * Route-level envelope for a people action: only type and length. The rules
 * (known action, valid role, `sel_` seller id) stay in `parsePeopleAction`
 * (`apps/commerce-api/src/lib/people.ts`), which remains authoritative; this
 * gate only stops a mistyped or absurdly long body from reaching it.
 */
const peopleActionBodySchema = z.object({
  action: z.string().min(1).max(40),
  email: z.string().min(1).max(254),
  seller_id: z.string().max(120).optional(),
  role_id: z.string().max(120).optional(),
  seller_member_id: z.string().max(120).optional(),
  reason: z.string().max(400).optional(),
});

/**
 * Administrative actions on one person. Every rule is checked here, not in the screen:
 * an account needs its own password before it can be an administrator or join a store,
 * nobody removes or blocks themselves or the last administrator, and an owner only stops
 * being it when somebody else is made one. One at a time: two administrators could otherwise
 * block each other at once.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  await req.scope
    .resolve(Modules.LOCKING)
    .execute("agestyles-people", async () => void (await act(req, res)), { timeout: 20 });
}

async function act(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!peopleActionBodySchema.safeParse(req.body ?? {}).success) {
    return res.status(400).json({ message: "La acción no tiene un formato válido." });
  }
  let action;
  try {
    action = parsePeopleAction(req.body);
  } catch (error) {
    if (error instanceof PeopleError) return res.status(400).json({ message: error.message });
    throw error;
  }
  const people = await loadPeople(req.scope);
  const person = people.find((entry) => entry.email === action.email);
  if (!person) return res.status(404).json({ message: "No existe esa persona." });
  const auth = req.scope.resolve(Modules.AUTH) as unknown as Auth;
  const identity = async () => {
    const [provider] = await auth.listProviderIdentities({
      provider: "emailpass",
      entity_id: person.email,
    });
    return provider ? auth.retrieveAuthIdentity(provider.auth_identity_id) : null;
  };
  const fail = (status: number, message: string) => res.status(status).json({ message });
  const noPassword =
    "Esta persona aún no tiene contraseña: debe entrar una vez en la Tienda (las cuentas del catálogo antiguo se activan así) o recibir una invitación.";

  switch (action.action) {
    case "grant_admin": {
      if (person.user_id) return fail(409, "Ya es administradora del marketplace.");
      const account = await identity();
      if (!account) return fail(409, noPassword);
      // Not Medusa's account workflow: it refuses an identity that was an administrator before,
      // because taking it away leaves `user_id: null` behind (AG-203).
      const { result: users } = await createUsersWorkflow(req.scope).run({
        input: {
          users: [
            {
              email: person.email,
              first_name: person.first_name ?? undefined,
              last_name: person.last_name ?? undefined,
            },
          ],
        },
      });
      try {
        await auth.updateAuthIdentities({
          id: account.id,
          app_metadata: { ...(account.app_metadata ?? {}), user_id: users[0].id },
        });
      } catch (error) {
        // Without its identity the user could not sign in, and would look like an administrator.
        await req.scope.resolve(Modules.USER).deleteUsers([users[0].id]);
        throw error;
      }
      break;
    }
    case "revoke_admin": {
      if (!person.user_id) return fail(409, "No es administradora del marketplace.");
      if (person.user_id === req.auth_context.actor_id)
        return fail(409, "No puedes quitarte la administración a ti mismo.");
      if (people.filter((entry) => entry.user_id).length <= 1)
        return fail(409, "Debe quedar al menos un administrador.");
      const account = await identity();
      await removeUserAccountWorkflow(req.scope).run({ input: { userId: person.user_id } });
      await leaveManagedStores(req.scope, account?.app_metadata?.member_id);
      break;
    }
    case "add_to_store": {
      if (person.stores.some((store) => store.seller_id === action.seller_id))
        return fail(409, "Ya forma parte del equipo de esa tienda.");
      const account = await identity();
      if (!account) return fail(409, noPassword);
      await addSellerMemberWorkflow(req.scope).run({
        input: {
          seller_id: action.seller_id,
          member_id: await memberOf(req.scope, account, person),
          role_id: action.role_id,
        },
      });
      break;
    }
    case "make_owner": {
      const store = person.stores.find(
        (entry) => entry.seller_member_id === action.seller_member_id,
      );
      if (!store) return fail(404, "Esa persona no está en esa tienda.");
      if (person.blocked) return fail(409, "Esta cuenta está bloqueada. Desbloquéala antes.");
      if (await makeOwner(req.scope, store.seller_id, store.seller_member_id))
        await notifySafely("store owner changed", () =>
          notifySellerMembers(req.scope, {
            event_code: "seller_owner_changed",
            seller_id: store.seller_id,
            params: {
              store: store.seller_name,
              owner:
                [person.first_name, person.last_name].filter(Boolean).join(" ") || person.email,
            },
            key: ["owner_changed", store.seller_id, new Date().toISOString()],
          }),
        );
      break;
    }
    case "send_password_link": {
      const account = await identity();
      if (!account) return fail(409, noPassword);
      if (person.blocked) return fail(409, "Esta cuenta está bloqueada. Desbloquéala antes.");
      await sendPasswordLink(req.scope, person.email, account);
      break;
    }
    case "block": {
      const problem = blockProblem(people, person, req.auth_context.actor_id);
      if (problem) return fail(409, problem);
      if (person.blocked) break;
      const account = await identity();
      if (!account) return fail(409, "Esta persona no tiene contraseña: no puede entrar.");
      await blockAccount(req.scope, account, action.reason, req.auth_context.actor_id);
      break;
    }
    case "unblock": {
      const account = await identity();
      if (account && person.blocked) await unblockAccount(req.scope, account);
      break;
    }
    case "change_role":
    case "remove_from_store": {
      const store = person.stores.find(
        (entry) => entry.seller_member_id === action.seller_member_id,
      );
      if (!store) return fail(404, "Esa persona no está en esa tienda.");
      if (store.is_owner)
        return fail(
          409,
          "Es quien tiene la tienda. Haz propietaria a otra persona del equipo antes de cambiarle el rol.",
        );
      if (action.action === "change_role") {
        await updateMemberRoleWorkflow(req.scope).run({
          input: { seller_member_id: store.seller_member_id, role_id: action.role_id },
        });
      } else {
        await removeSellerMemberWorkflow(req.scope).run({
          input: { seller_member_id: store.seller_member_id, seller_id: store.seller_id },
        });
      }
      break;
    }
  }

  const updated = (await loadPeople(req.scope)).find((entry) => entry.email === person.email);
  res.json({ person: updated ?? null });
}
