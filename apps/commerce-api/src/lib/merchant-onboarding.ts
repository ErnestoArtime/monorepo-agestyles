import {
  MERCHANT_ONBOARDING_MODULE,
  type MerchantOnboardingService,
} from "@agestyles/merchant-onboarding";
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { createSellerAccountWorkflow } from "@mercurjs/core/workflows";
import { z } from "zod";
import { startTrial } from "./plan-billing";
import { recordReferral } from "./referrals";

const draftInput = z.strictObject({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(800),
  public_email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.union([z.literal(""), z.email()])),
});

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
    ? (await query.graph({ entity: "seller", fields: ["status"], filters: { id: sellerId } }))
        .data[0]
    : undefined;
  return {
    application: {
      name: application.name,
      description: application.description,
      public_email: application.public_email,
      status: sellerId ? (seller?.status ?? "submitted") : "draft",
    },
  };
}

function applicationHandle(draft: Application) {
  const slug = draft.name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");
  return `${slug || "tienda"}-${draft.id.replace(/^storeapp_/, "").toLowerCase()}`;
}

async function applicationIdentity(req: AuthenticatedMedusaRequest, identityId: string) {
  return req.scope.resolve(Modules.AUTH).retrieveAuthIdentity(identityId, {
    relations: ["provider_identities"],
  });
}

async function alreadyCreatedSeller(
  query: ReturnType<typeof context>["query"],
  memberId: unknown,
  handle: string,
): Promise<string | undefined> {
  if (typeof memberId !== "string") return undefined;
  const {
    data: [membership],
  } = await query.graph({
    entity: "seller_member",
    fields: ["seller.id"],
    filters: { member_id: memberId, is_owner: true, seller: { handle } },
  });
  return membership?.seller?.id;
}

export async function getStoreApplication(req: AuthenticatedMedusaRequest) {
  const { query, find } = context(req);
  return response(query, await find());
}

export async function saveStoreApplication(req: AuthenticatedMedusaRequest) {
  const input = draftInput.safeParse(req.body);
  if (!input.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Revisa el nombre, la descripción y el correo público de la tienda.",
    );
  }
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
        const sellerId = await alreadyCreatedSeller(
          query,
          app_metadata?.member_id,
          applicationHandle(draft),
        );
        if (sellerId) {
          return response(
            query,
            await service.updateStoreApplications({ id: draft.id, seller_id: sellerId }),
          );
        }
      }
      const saved = draft
        ? await service.updateStoreApplications({ id: draft.id, ...input.data })
        : await service.createStoreApplications({ customer_id: customerId, ...input.data });
      return response(query, saved);
    },
    { timeout: 15 },
  );
}

export async function submitStoreApplication(req: AuthenticatedMedusaRequest) {
  // `referral` (AG-80) is the inviting store's handle, not part of the draft the text must match.
  const { referral, ...draftBody } = (req.body ?? {}) as Record<string, unknown>;
  const expected = draftInput.safeParse(draftBody);
  const { customerId, identityId, service, query, locking, find } = context(req);
  return locking.execute(
    `merchant-onboarding:${customerId}`,
    async () => {
      const draft = await find();
      if (!draft || draft.description.length < 10 || !draft.public_email) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Guarda una descripción de al menos 10 caracteres y un correo público antes de enviar.",
        );
      }
      if (draft.seller_id) return response(query, draft);
      if (
        !expected.success ||
        draft.name !== expected.data.name ||
        draft.description !== expected.data.description ||
        draft.public_email !== expected.data.public_email
      ) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "El borrador cambió. Vuelve a consultarlo antes de enviarlo.",
        );
      }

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

      // The stable slug allows recovery if the seller workflow finishes before the draft is updated.
      // The membership check ensures that a slug match can only recover this account's own seller.
      const handle = applicationHandle(draft);
      const existing = await alreadyCreatedSeller(query, memberId, handle);
      const sellerId =
        existing ??
        (
          await createSellerAccountWorkflow(req.scope).run({
            input: {
              auth_identity_id: identityId,
              member_id: memberId,
              member_email: email,
              first_name: customer.first_name ?? undefined,
              last_name: customer.last_name ?? undefined,
              seller: {
                name: draft.name,
                handle,
                email: draft.public_email,
                description: draft.description,
                currency_code: "usd",
              },
            },
          })
        ).result.id;

      if (!existing) {
        await recordReferral(req.scope, sellerId, referral);
        // AG-82: every new store starts with the 30-day trial (when the «Prueba» plan exists).
        await startTrial(req.scope, sellerId);
      }

      const submitted = await service.updateStoreApplications({
        id: draft.id,
        seller_id: sellerId,
      });
      return response(query, submitted);
    },
    { timeout: 20 },
  );
}
