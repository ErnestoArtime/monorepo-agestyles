import {
  MERCHANT_ONBOARDING_MODULE,
  type MerchantOnboardingService,
} from "@agestyles/merchant-onboarding";
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { createSellerAccountWorkflow, updateSellersWorkflow } from "@mercurjs/core/workflows";
import { z } from "zod";
import { notifyAdmins, notifySafely, notifySellerMembers, queryGraph } from "./notifications";
import { startTrial } from "./plan-billing";
import { recordReferral } from "./referrals";
import { freeHandle, withHandles } from "./store-handle";
import { storeSlug } from "./store-handle-rules";
import { parseInfoBody, readSellerInfo, writeSellerInfo } from "./store-info";
import { renameStore } from "./store-name";

const draftInput = z.strictObject({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(800),
  // Apps from before AG-253 ask for a public email instead of the WhatsApp.
  public_email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.union([z.literal(""), z.email()]))
    .default(""),
  whatsapp: z.string().trim().max(40).default(""),
});

async function parseDraft(body: unknown) {
  const input = draftInput.safeParse(body);
  if (!input.success)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Revisa el nombre, la descripción y el WhatsApp de la tienda.",
    );
  const { whatsapp } = await parseInfoBody({ whatsapp: input.data.whatsapp });
  return { ...input.data, whatsapp };
}

type Application = Awaited<ReturnType<MerchantOnboardingService["retrieveStoreApplication"]>>;

function context(req: AuthenticatedMedusaRequest) {
  const {
    actor_id: customerId,
    auth_identity_id: identityId,
    actor_type: actorType,
  } = req.auth_context ?? {};
  if (!customerId || !identityId || actorType !== "customer") {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Inicia sesión con tu cuenta de AgeStyles.",
    );
  }
  const service = req.scope.resolve<MerchantOnboardingService>(MERCHANT_ONBOARDING_MODULE);
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const locking = req.scope.resolve(Modules.LOCKING);
  const find = async () => {
    const [application] = await service.listStoreApplications(
      { customer_id: customerId },
      { take: 1 },
    );
    return application;
  };
  return { customerId, identityId, service, query, locking, find };
}

async function response(query: ReturnType<typeof context>["query"], application?: Application) {
  if (!application) return { application: null };
  const sellerId = application.seller_id;
  const seller = sellerId
    ? (
        await query.graph({
          entity: "seller",
          fields: ["status", "status_reason"],
          filters: { id: sellerId },
        })
      ).data[0]
    : undefined;
  const rejected = seller?.status === "pending_approval" && Boolean(application.rejected_at);
  return {
    application: {
      name: application.name,
      description: application.description,
      public_email: application.public_email,
      whatsapp: application.whatsapp ?? "",
      status: rejected ? "rejected" : sellerId ? (seller?.status ?? "submitted") : "draft",
      reason: rejected ? application.rejection_reason : (seller?.status_reason ?? null),
    },
  };
}

/** The address of applications sent before AG-253, which carried their whole identifier. */
const longHandle = (draft: Application) =>
  `${storeSlug(draft.name)}-${draft.id.replace(/^storeapp_/, "").toLowerCase()}`;

async function applicationIdentity(req: AuthenticatedMedusaRequest, identityId: string) {
  return req.scope.resolve(Modules.AUTH).retrieveAuthIdentity(identityId, {
    relations: ["provider_identities"],
  });
}

async function alreadyCreatedSeller(
  query: ReturnType<typeof context>["query"],
  memberId: unknown,
  draft: Application,
): Promise<string | undefined> {
  if (typeof memberId !== "string") return undefined;
  const {
    data: [membership],
  } = await query.graph({
    entity: "seller_member",
    fields: ["seller.id"],
    filters: {
      member_id: memberId,
      is_owner: true,
      seller: { handle: draft.handle ?? longHandle(draft) },
    },
  });
  return membership?.seller?.id;
}

export async function getStoreApplication(req: AuthenticatedMedusaRequest) {
  const { query, find } = context(req);
  return response(query, await find());
}

export async function saveStoreApplication(req: AuthenticatedMedusaRequest) {
  const input = await parseDraft(req.body);
  const { customerId, identityId, service, query, locking, find } = context(req);
  return locking.execute(
    `merchant-onboarding:${customerId}`,
    async () => {
      const draft = await find();
      if (draft?.seller_id) {
        throw new MedusaError(MedusaError.Types.CONFLICT, "La solicitud ya fue enviada.");
      }
      if (draft) {
        const { app_metadata } = await applicationIdentity(req, identityId);
        const sellerId = await alreadyCreatedSeller(query, app_metadata?.member_id, draft);
        if (sellerId) {
          return response(
            query,
            await service.updateStoreApplications({ id: draft.id, seller_id: sellerId }),
          );
        }
      }
      const saved = draft
        ? await service.updateStoreApplications({ id: draft.id, ...input })
        : await service.createStoreApplications({ customer_id: customerId, ...input });
      return response(query, saved);
    },
    { timeout: 15 },
  );
}

/**
 * Mercur needs an email of each store that no other has, and gives it to anybody who asks. Without
 * a public one it gets an address that goes nowhere, never the account of its owner.
 */
export const internalEmail = (handle: string) => `${handle}@tienda.invalid`;

/** Whoever creates a store twice with the same name reads why, not Mercur's message. */
export async function withFreeName<T>(name: string, work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const message = (error as Error)?.message ?? "";
    if (/already exists/i.test(message) && /name/i.test(message))
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Ya hay una tienda que se llama «${name}». Elige otro nombre, por ejemplo añadiendo tu barrio.`,
      );
    throw error;
  }
}

export async function writeWhatsapp(
  scope: Pick<MedusaContainer, "resolve">,
  sellerId: string,
  whatsapp: string | null,
) {
  if (!whatsapp) return;
  await writeSellerInfo(scope, sellerId, { ...(await readSellerInfo(scope, sellerId)), whatsapp });
}

/** Saves what the person wrote and sends it, or sends again the application that was rejected. */
export async function submitStoreApplication(req: AuthenticatedMedusaRequest) {
  // `referral` (AG-80) is the inviting store's handle, not part of the application.
  const { referral, ...body } = (req.body ?? {}) as Record<string, unknown>;
  const input = await parseDraft(body);
  const { customerId, identityId, service, query, locking, find } = context(req);
  return locking.execute(
    `merchant-onboarding:${customerId}`,
    async () => {
      const current = await find();
      if (current?.seller_id && !current.rejected_at) return response(query, current);
      if (input.description.length < 10)
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Cuenta qué vende tu tienda con al menos 10 caracteres.",
        );
      if (!input.whatsapp && !input.public_email)
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Escribe el WhatsApp de la tienda: es por donde te escribirán los compradores.",
        );
      if (current?.seller_id) return resubmit(req.scope, current, input);

      const identity = await applicationIdentity(req, identityId);
      const email = identity.provider_identities?.find(
        ({ provider }) => provider === "emailpass",
      )?.entity_id;
      if (!email || identity.app_metadata?.customer_id !== customerId) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Vuelve a iniciar sesión con tu correo.",
        );
      }
      const memberId =
        typeof identity.app_metadata.member_id === "string"
          ? identity.app_metadata.member_id
          : undefined;
      const customer = await req.scope.resolve(Modules.CUSTOMER).retrieveCustomer(customerId);

      // The kept address allows recovery if the seller workflow finished before the application was
      // updated; the membership check ensures that it only recovers this account's own seller.
      const existing = current && (await alreadyCreatedSeller(query, memberId, current));
      let draft = current;
      const sellerId =
        existing ??
        (await withHandles(req.scope, async () => {
          const handle = await freeHandle(req.scope, input.name);
          draft = current
            ? await service.updateStoreApplications({ id: current.id, ...input, handle })
            : await service.createStoreApplications({ customer_id: customerId, ...input, handle });
          return withFreeName(
            input.name,
            async () =>
              (
                await createSellerAccountWorkflow(req.scope).run({
                  input: {
                    auth_identity_id: identityId,
                    member_id: memberId,
                    member_email: email,
                    first_name: customer.first_name ?? undefined,
                    last_name: customer.last_name ?? undefined,
                    seller: {
                      name: input.name,
                      handle,
                      email: input.public_email || internalEmail(handle),
                      description: input.description,
                      currency_code: "usd",
                    },
                  },
                })
              ).result.id,
          );
        }));

      if (!existing) {
        await recordReferral(req.scope, sellerId, referral);
        // AG-82: every new store starts with the 30-day trial (when the «Prueba» plan exists).
        await startTrial(req.scope, sellerId);
      }
      await writeWhatsapp(req.scope, sellerId, input.whatsapp);

      return response(
        query,
        await service.updateStoreApplications({ id: draft!.id, seller_id: sellerId }),
      );
    },
    { timeout: 20 },
  );
}

/** A corrected application: the same store, waiting again for the administration (AG-253). */
async function resubmit(
  scope: Pick<MedusaContainer, "resolve">,
  application: Application,
  input: Awaited<ReturnType<typeof parseDraft>>,
) {
  const sellerId = application.seller_id!;
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const service = scope.resolve<MerchantOnboardingService>(MERCHANT_ONBOARDING_MODULE);
  const {
    data: [seller],
  } = await query.graph({ entity: "seller", fields: ["status"], filters: { id: sellerId } });
  // Approved, or closed, after all: the application no longer changes the store.
  if (seller?.status !== "pending_approval") return response(query, application);
  const renamed = input.name !== application.name;
  if (renamed) await renameStore(scope, sellerId, input.name);
  await withHandles(scope, async () => {
    // Nobody has seen this store yet: its address follows its name.
    const handle = renamed ? await freeHandle(scope, input.name, sellerId) : undefined;
    await updateSellersWorkflow(scope as MedusaContainer).run({
      input: {
        selector: { id: sellerId },
        update: { description: input.description, ...(handle ? { handle } : {}) },
      },
    });
    if (handle) await service.updateStoreApplications({ id: application.id, handle });
  });
  await writeWhatsapp(scope, sellerId, input.whatsapp);
  const sent = await service.updateStoreApplications({
    id: application.id,
    ...input,
    rejected_at: null,
    rejection_reason: null,
  });
  await notifySafely("store application sent again", () =>
    notifyAdmins(scope, {
      event_code: "admin_store_resubmitted",
      params: { store: input.name, seller_id: sellerId },
      key: ["store_resubmitted", sellerId, new Date().toISOString()],
    }),
  );
  return response(query, sent);
}

/** The administration asks for changes: the person reads why and sends the same application. */
export async function rejectStoreApplication(
  scope: Pick<MedusaContainer, "resolve">,
  sellerId: string,
  body: unknown,
) {
  const raw = (body as { reason?: unknown } | undefined)?.reason;
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (reason.length < 5 || reason.length > 300)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Escribe qué tiene que corregir (de 5 a 300 caracteres): lo leerá en el aviso y en el correo.",
    );
  const service = scope.resolve<MerchantOnboardingService>(MERCHANT_ONBOARDING_MODULE);
  const [found] = await service.listStoreApplications({ seller_id: sellerId }, { take: 1 });
  if (!found)
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Esta tienda no salió de una solicitud, así que no hay nada que devolver. Puedes cerrarla.",
    );
  return scope.resolve(Modules.LOCKING).execute(
    `merchant-onboarding:${found.customer_id}`,
    async () => {
      const {
        data: [seller],
      } = await queryGraph(scope).graph({
        entity: "seller",
        fields: ["name", "status"],
        filters: { id: sellerId },
      });
      if (seller?.status !== "pending_approval")
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Solo se devuelve una tienda pendiente de aprobación.",
        );
      const application = await service.retrieveStoreApplication(found.id);
      if (application.rejected_at) return { changed: false };
      await service.updateStoreApplications({
        id: found.id,
        rejected_at: new Date(),
        rejection_reason: reason,
      });
      await notifySafely("store application rejected", () =>
        notifySellerMembers(scope, {
          event_code: "seller_store_rejected",
          seller_id: sellerId,
          params: { store: String(seller.name ?? ""), reason },
          key: ["store_rejected", sellerId, new Date().toISOString()],
        }),
      );
      return { changed: true };
    },
    { timeout: 20 },
  );
}

/** The stores whose application was sent back and has not been sent again. */
export async function rejectedApplications(scope: Pick<MedusaContainer, "resolve">) {
  const service = scope.resolve<MerchantOnboardingService>(MERCHANT_ONBOARDING_MODULE);
  const rows = await service.listStoreApplications(
    { rejected_at: { $ne: null } },
    { select: ["id", "seller_id"], take: 1000 },
  );
  return rows.flatMap(({ seller_id }) => (seller_id ? [seller_id] : []));
}
