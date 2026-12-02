import {
  authenticate,
  defineMiddlewares,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http";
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
      matcher: "/store/carts/:id/line-items",
      method: "POST",
      middlewares: [catalogOnlyGate],
    },
    {
      matcher: "/store/orders/:id/manual-payments",
      method: "POST",
      bodyParser: { sizeLimit: "6mb" },
    },
  ],
});
