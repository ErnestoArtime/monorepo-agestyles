import {
  authenticate,
  defineMiddlewares,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http";
import { memberLimit, planModuleGate, productCreateLimit, productUpdateLimit } from "../lib/plans";
import { assertOfferCanBeCarted } from "../lib/sales-mode";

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

export default defineMiddlewares({
  routes: [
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
      matcher: "/store/agestyles/cart-coupon",
      methods: ["POST", "DELETE"],
      middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })],
    },
    {
      matcher: "/store/carts/:id/line-items",
      method: "POST",
      middlewares: [catalogOnlyGate],
    },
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
    // Plans (AG-82): a module outside the store's plan answers 403, and limits are checked on add.
    { matcher: "/vendor/agestyles/*", middlewares: [planModuleGate] },
    // A regular expression on purpose: Medusa sorts a static `/vendor/products` before Mercur's
    // `/vendor/*`, which is what authenticates the member and selects the store (AG-82).
    { matcher: /^\/vendor\/products$/, method: "POST", middlewares: [productCreateLimit] },
    { matcher: "/vendor/products/:id", method: "POST", middlewares: [productUpdateLimit] },
    {
      matcher: "/vendor/agestyles/products/:id/changes",
      method: "POST",
      middlewares: [productUpdateLimit],
    },
    { matcher: "/vendor/sellers/:id/members", method: "POST", middlewares: [memberLimit] },
    {
      matcher: "/store/orders/:id/manual-payments",
      method: "POST",
      bodyParser: { sizeLimit: "6mb" },
    },
  ],
});
