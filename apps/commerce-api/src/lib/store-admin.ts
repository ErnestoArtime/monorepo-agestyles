import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import {
  approveSellerWorkflow,
  createSellersWorkflow,
  updateSellersWorkflow,
} from "@mercurjs/core/workflows";
import {
  MERCHANT_ONBOARDING_MODULE,
  type MerchantOnboardingService,
} from "@agestyles/merchant-onboarding";
import { internalEmail, withFreeName, writeWhatsapp } from "./merchant-onboarding";
import { notifySafely, notifySellerMembers, queryGraph } from "./notifications";
import { listOrders } from "./order-list";
import { startTrial } from "./plan-billing";
import { readStoreAccess } from "./plans";
import { changeHandle, freeHandle, OLD_HANDLES_KEY, withHandles } from "./store-handle";
import { parseInfoBody, publicWhatsapp, readSellerInfo } from "./store-info";
import { MANAGED_KEY, markOwnerInvite, OWNER_INVITE_KEY, teams } from "./store-membership";
import { parseStoreName, renameStore } from "./store-name";

/** What the administration sees and does with one store, apart from its orders (AG-253). */
const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function parseEmail(value: unknown) {
  const email = text(value).toLowerCase();
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw invalid("Escribe el correo de quien será propietario.");
  return email;
}

async function seller(scope: MedusaContainer, sellerId: string, fields: string[]) {
  const { data } = await queryGraph(scope).graph({
    entity: "seller",
    fields: ["id", ...fields],
    filters: { id: sellerId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
  return data[0] as Record<string, any>;
}

export async function storeSummary(scope: MedusaContainer, sellerId: string, memberId: unknown) {
  const store = await seller(scope, sellerId, ["status", "handle", "metadata"]);
  const [orders, { data: offers }, access, info, { data: members }, invites, applications] =
    await Promise.all([
      listOrders(scope, sellerId, {}),
      queryGraph(scope).graph({
        entity: "offer",
        fields: ["product_id"],
        filters: { seller_id: sellerId },
        pagination: { take: 10_000 },
      }),
      readStoreAccess(scope, sellerId),
      readSellerInfo(scope, sellerId),
      queryGraph(scope).graph({
        entity: "seller_member",
        fields: ["member_id", "role_id", "is_owner", "metadata"],
        filters: { seller_id: sellerId },
      }),
      teams(scope).listMemberInvites({ seller_id: sellerId, accepted: false }),
      scope
        .resolve<MerchantOnboardingService>(MERCHANT_ONBOARDING_MODULE)
        .listStoreApplications({ seller_id: sellerId }, { take: 1 }),
    ]);
  const { delivered = 0, canceled = 0, ...open } = orders.stages;
  const mine = members.find((row) => row.member_id === memberId) as
    | { role_id?: string | null; is_owner?: boolean; metadata?: Record<string, unknown> | null }
    | undefined;
  const invite = invites.find(({ metadata }) => metadata?.[OWNER_INVITE_KEY]);
  const [application] = applications;
  return {
    status: store.status,
    handle: store.handle,
    old_handles: store.metadata?.[OLD_HANDLES_KEY] ?? [],
    orders: {
      open: Object.values(open).reduce((total, count) => total + count, 0),
      total: Object.values(orders.stages).reduce((total, count) => total + count, 0),
      delivered,
      canceled,
    },
    products: new Set(offers.map(({ product_id }) => product_id)).size,
    plan: access.unrestricted
      ? null
      : { name: access.plan.name, ends_at: access.ends_at, expired: access.expired },
    whatsapp: info.whatsapp ?? info.phones[0] ?? null,
    has_owner: members.some(({ is_owner }) => is_owner),
    owner_invite: invite ? { email: invite.email, expires_at: invite.expires_at } : null,
    // Only an application can be sent back to be corrected.
    application: application
      ? { rejected_at: application.rejected_at, reason: application.rejection_reason }
      : null,
    mine: mine
      ? {
          is_owner: Boolean(mine.is_owner),
          runs: Boolean(mine.is_owner) || mine.role_id === "role_seller_administration",
          managed: Boolean(mine.metadata?.[MANAGED_KEY]),
        }
      : null,
  };
}

/**
 * How to reach each store besides what it publishes (AG-304): its WhatsApp and who owns it, or who
 * was invited to. A new store has nothing else, and it is the one that has to be written to.
 */
export async function storeContacts(scope: MedusaContainer) {
  const query = queryGraph(scope);
  const [{ data: stores }, { data: owners }, invites] = await Promise.all([
    query.graph({ entity: "seller", fields: ["id", "metadata"], pagination: { take: 5000 } }),
    query.graph({
      entity: "seller_member",
      fields: ["seller_id", "member.email"],
      filters: { is_owner: true },
      pagination: { take: 5000 },
    }),
    teams(scope).listMemberInvites({ accepted: false }, { take: 5000 }),
  ]);
  const emails = new Map<string, string>();
  for (const { seller_id: id, email, metadata } of invites)
    if (metadata?.[OWNER_INVITE_KEY]) emails.set(id, email);
  for (const { seller_id: id, member } of owners as Record<string, any>[])
    if (member?.email) emails.set(id, member.email);
  return Object.fromEntries(
    (stores as Record<string, any>[]).map(({ id, metadata }) => [
      id as string,
      {
        whatsapp: publicWhatsapp(metadata),
        email: emails.get(id) ?? null,
      },
    ]),
  );
}

/** An open store for somebody else, who gets the invitation to own it. */
export async function createStoreFor(scope: MedusaContainer, body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  const name = parseStoreName(input.name);
  const email = parseEmail(input.owner_email);
  const description = text(input.description);
  if (description.length > 800) throw invalid("La descripción admite hasta 800 caracteres.");
  const { whatsapp } = await parseInfoBody({ whatsapp: text(input.whatsapp) });
  if (!whatsapp) throw invalid("Escribe el WhatsApp de la tienda.");
  const sellerId = await withHandles(scope, async () => {
    const handle = await freeHandle(scope, name);
    return withFreeName(name, async () => {
      const { result } = await createSellersWorkflow(scope).run({
        input: {
          sellers: [
            {
              name,
              handle,
              email: internalEmail(handle),
              description: description || undefined,
              currency_code: "usd",
              member: { email },
            },
          ],
        },
      });
      return result[0].id;
    });
  });
  await markOwnerInvite(scope, sellerId, email);
  await writeWhatsapp(scope, sellerId, whatsapp);
  await startTrial(scope, sellerId);
  await approveSellerWorkflow(scope).run({ input: { seller_id: sellerId } });
  return { id: sellerId, name };
}

export async function readStoreProfile(scope: MedusaContainer, sellerId: string) {
  const store = await seller(scope, sellerId, [
    "name",
    "handle",
    "description",
    "logo",
    "banner",
    "metadata",
  ]);
  return {
    name: store.name,
    handle: store.handle,
    description: store.description ?? null,
    logo: store.logo ?? null,
    banner: store.banner ?? null,
    old_handles: store.metadata?.[OLD_HANDLES_KEY] ?? [],
  };
}

const image = (value: unknown, label: string) => {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 2000 || !/^https?:\/\//.test(value))
    throw invalid(`${label} no es válido.`);
  return value;
};

/** Name, address, logo, cover and description; only what is sent changes. */
export async function writeStoreProfile(scope: MedusaContainer, sellerId: string, body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  const update: Record<string, string | null> = {};
  if (input.description !== undefined) {
    update.description = text(input.description) || null;
    if ((update.description?.length ?? 0) > 800)
      throw invalid("La descripción admite hasta 800 caracteres.");
  }
  if (input.logo !== undefined) update.logo = image(input.logo, "El logo");
  if (input.banner !== undefined) update.banner = image(input.banner, "La portada");
  await seller(scope, sellerId, []);
  // First what somebody else may already have: if it is refused, nothing else changes.
  if (input.handle !== undefined) await changeHandle(scope, sellerId, input.handle);
  if (input.name !== undefined) await renameStore(scope, sellerId, input.name);
  if (Object.keys(update).length)
    await updateSellersWorkflow(scope).run({ input: { selector: { id: sellerId }, update } });
  return readStoreProfile(scope, sellerId);
}

/** One notice for one store, the open ones or all; the attempt makes a second press harmless. */
export async function announce(scope: MedusaContainer, body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  const title = text(input.title);
  const message = text(input.body);
  if (title.length < 3 || title.length > 80)
    throw invalid("El título debe tener entre 3 y 80 caracteres.");
  if (message.length < 5 || message.length > 600)
    throw invalid("El texto debe tener entre 5 y 600 caracteres.");
  const attempt = text(input.request_id);
  if (!/^[A-Za-z0-9-]{8,60}$/.test(attempt)) throw invalid("Vuelve a abrir el aviso y envíalo.");
  const audience = text(input.audience);
  if (audience !== "all" && audience !== "open" && !/^sel_[A-Za-z0-9]+$/.test(audience))
    throw invalid("Elige a quién va el aviso.");
  const { data: stores } = await queryGraph(scope).graph({
    entity: "seller",
    fields: ["id"],
    filters:
      audience === "all"
        ? { status: { $ne: "terminated" } }
        : audience === "open"
          ? { status: "open" }
          : { id: audience },
    pagination: { take: 5000 },
  });
  if (!stores.length)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No hay ninguna tienda a la que avisar.");
  let people = 0;
  let reached = 0;
  for (const { id } of stores)
    await notifySafely("announcement", async () => {
      const count = await notifySellerMembers(scope, {
        event_code: "seller_announcement",
        seller_id: String(id),
        params: { title, body: message },
        key: ["announcement", attempt, String(id)],
      });
      people += count;
      if (count) reached += 1;
    });
  return { stores: reached, people };
}
