import {
  allowFields,
  authenticate,
  defineMiddlewares,
  type AuthenticatedMedusaRequest,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { accountDeleted } from "../lib/account-deletion";
import { recordAdminWrites } from "../lib/admin-log";
import { blockedLoginGate, identityBlocked } from "../lib/blocked-accounts";
import { endedBuyerSession, openSessionGate } from "../lib/business-sessions";
import { refreshStalePrices } from "../lib/cart-prices";
import { deliveryNoteProblem } from "../lib/delivery-note-rules";
import { renewableInvite } from "../lib/member-invites";
import { memberLimit, planModuleGate, productCreateLimit, productUpdateLimit } from "../lib/plans";
import { administratorExists } from "../lib/people";
import { publicMetadataOnly } from "../lib/public-metadata";
import { WITHDRAWN_KEY } from "../lib/product-withdrawal";
import { hasPublicationMetadata } from "../lib/product-publication";
import { assertOfferCanBeCarted } from "../lib/sales-mode";
import { registerEmailGate } from "../lib/register-email";
import { profileOnly } from "../lib/store-name";
import { assertLineStoreOpen, assertOfferStoreOpen } from "../lib/store-closure";

/** Stores that take orders by WhatsApp (AG-80) cannot receive cart lines. */
async function catalogOnlyGate(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    await assertOfferCanBeCarted(
      req.scope,
      (req.body as { offer_id?: unknown } | undefined)?.offer_id,
    );
    next();
  } catch (error) {
    next(error);
  }
}

/** A store closed for now (AG-257) takes no new units; `complete` is refused by its hook. */
async function openStoreGate(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    if (req.params.line_id) await assertLineStoreOpen(req.scope, req.params.id, req.params.line_id);
    else
      await assertOfferStoreOpen(
        req.scope,
        (req.body as { offer_id?: unknown } | undefined)?.offer_id,
      );
    next();
  } catch (error) {
    next(error);
  }
}

/** A cart is always read with today's prices (AG-225); if they cannot be renewed, as it was. */
async function currentPrices(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  await refreshStalePrices(req.scope, req.params.id).catch(() => undefined);
  next();
}

/** Nobody pays a price other than the one on screen: if one changed, the buyer looks again. */
async function agreedPrices(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    if (await refreshStalePrices(req.scope, req.params.id)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "No se hizo el pedido: el precio de algún producto ha cambiado. Revisa tu carrito y confirma de nuevo.",
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}

function deliveryNoteGate(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  const problem = deliveryNoteProblem(req.body);
  next(problem ? new MedusaError(MedusaError.Types.INVALID_DATA, problem) : undefined);
}

/**
 * A session lasts a day and Medusa does not check that its administrator still is one: whoever
 * lost the administration kept it until the token expired (AG-203).
 */
async function currentAdministratorGate(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    const { actor_id: actorId, actor_type: actorType } =
      (req as Partial<AuthenticatedMedusaRequest>).auth_context ?? {};
    if (actorType === "user" && actorId && !(await administratorExists(req.scope, actorId))) {
      res.status(401).json({ message: "Ya no tienes acceso a la administración." });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}

/** A deleted account, or a blocked one (AG-253), answers like an expired session (AG-215). */
async function deletedAccountGate(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    const auth = (req as Partial<AuthenticatedMedusaRequest>).auth_context;
    if (auth?.actor_id && (await accountDeleted(req.scope, auth.actor_id))) {
      res.status(401).json({ message: "Esta cuenta se ha borrado." });
      return;
    }
    if (await identityBlocked(req.scope, auth?.auth_identity_id)) {
      res.status(401).json({ message: "Esta cuenta está bloqueada." });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}

/** What the administration writes on a product, which its store cannot lift by editing it (AG-254). */
function ownMetadataOnly(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  const { metadata } = (req.body ?? {}) as { metadata?: Record<string, unknown> | null };
  next(
    metadata === null || (metadata && WITHDRAWN_KEY in metadata) || hasPublicationMetadata(metadata)
      ? new MedusaError(MedusaError.Types.NOT_ALLOWED, "Esos datos solo los cambia AgeStyles.")
      : undefined,
  );
}

function publicationMetadataOnly(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const { metadata } = (req.body ?? {}) as { metadata?: unknown };
  next(
    hasPublicationMetadata(metadata)
      ? new MedusaError(MedusaError.Types.NOT_ALLOWED, "Esos datos solo los cambia AgeStyles.")
      : undefined,
  );
}

export default defineMiddlewares({
  routes: [
    { matcher: "/store/*", middlewares: [endedBuyerSession, publicMetadataOnly] },
    {
      // What each line cost before its discount (AG-304). A regular expression goes before the
      // routes, and Mercur reads there which fields may be asked for.
      matcher: /^\/store\/order-groups\/[^/]+$/,
      method: "GET",
      middlewares: [allowFields("orders.items.original_total")],
    },
    {
      matcher: "/auth/:actor_type/:auth_provider",
      method: "POST",
      middlewares: [blockedLoginGate],
    },
    {
      matcher: "/auth/:actor_type/emailpass/register",
      method: "POST",
      middlewares: [registerEmailGate],
    },
    {
      matcher: "/business-session/member/start",
      method: "POST",
      middlewares: [authenticate("member", ["bearer"])],
    },
    {
      matcher: "/business-session/user/start",
      method: "POST",
      middlewares: [authenticate("user", ["bearer"])],
    },
    {
      matcher: "/admin/*",
      middlewares: [
        authenticate("user", ["bearer"], { allowUnauthenticated: true }),
        openSessionGate,
        currentAdministratorGate,
        recordAdminWrites,
      ],
    },
    {
      matcher: "/vendor/*",
      middlewares: [
        authenticate("member", ["bearer"], {
          allowUnauthenticated: true,
          allowUnregistered: true,
        }),
        openSessionGate,
      ],
    },
    {
      matcher: "/store/customers/me*",
      middlewares: [authenticate("customer", ["session", "bearer"]), deletedAccountGate],
    },
    {
      matcher: "/store/agestyles/account/delete",
      method: "POST",
      middlewares: [authenticate("customer", ["bearer"])],
    },
    {
      matcher: "/store/agestyles/account/password",
      method: "POST",
      bodyParser: { sizeLimit: "2kb" },
      middlewares: [authenticate("customer", ["bearer"]), deletedAccountGate],
    },
    {
      matcher: "/store/agestyles/reviews",
      method: "POST",
      bodyParser: { sizeLimit: "8kb" },
      middlewares: [authenticate("customer", ["bearer"]), deletedAccountGate],
    },
    {
      matcher: "/store/agestyles/reviews/orders/:id",
      method: "GET",
      middlewares: [authenticate("customer", ["bearer"]), deletedAccountGate],
    },
    {
      matcher: "/store/agestyles/store-application",
      methods: ["GET", "POST"],
      middlewares: [authenticate("customer", ["bearer"])],
    },
    {
      matcher: "/store/agestyles/store-application/submit",
      method: "POST",
      middlewares: [authenticate("customer", ["bearer"])],
    },
    {
      matcher: "/store/agestyles/buyer-chat",
      method: "POST",
      bodyParser: { sizeLimit: "3kb" },
      middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })],
    },
    {
      matcher: "/store/agestyles/payment-details",
      method: "POST",
      bodyParser: { sizeLimit: "1kb" },
      middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })],
    },
    {
      matcher: "/store/agestyles/cart-coupon",
      methods: ["POST", "DELETE"],
      middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })],
    },
    {
      matcher: "/store/carts/:id/line-items",
      method: "POST",
      middlewares: [catalogOnlyGate, openStoreGate],
    },
    {
      matcher: "/store/carts/:id/line-items/:line_id",
      method: "POST",
      middlewares: [openStoreGate],
    },
    { matcher: "/store/carts/:id", method: "GET", middlewares: [currentPrices] },
    { matcher: "/store/carts", method: "POST", middlewares: [deliveryNoteGate] },
    { matcher: "/store/carts/:id", method: "POST", middlewares: [deliveryNoteGate] },
    { matcher: "/store/carts/:id/complete", method: "POST", middlewares: [agreedPrices] },
    // Mercur's vendor route would bypass the checks for manual proofs and shared payments.
    {
      matcher: "/vendor/orders/:id/cancel",
      method: "POST",
      middlewares: [
        (_req, res) => {
          res.status(403).json({ message: "Cancela el pedido desde el detalle de la tienda." });
        },
      ],
    },
    { matcher: "/vendor/sellers/me", method: "POST", middlewares: [profileOnly] },
    // Plans (AG-82): a module outside the store's plan answers 403, and limits are checked on add.
    { matcher: "/vendor/agestyles/*", middlewares: [planModuleGate] },
    // A regular expression on purpose: Medusa sorts a static `/vendor/products` before Mercur's
    // `/vendor/*`, which is what authenticates the member and selects the store (AG-82).
    {
      matcher: /^\/vendor\/products$/,
      method: "POST",
      middlewares: [publicationMetadataOnly, productCreateLimit],
    },
    {
      matcher: "/vendor/products/:id",
      method: "POST",
      middlewares: [ownMetadataOnly, productUpdateLimit],
    },
    {
      matcher: "/vendor/agestyles/products/:id/changes",
      method: "POST",
      middlewares: [productUpdateLimit],
    },
    {
      matcher: "/vendor/sellers/:id/members",
      method: "POST",
      middlewares: [renewableInvite, memberLimit],
    },
    {
      matcher: "/store/orders/:id/manual-payments",
      method: "POST",
      bodyParser: { sizeLimit: "6mb" },
    },
  ],
});
