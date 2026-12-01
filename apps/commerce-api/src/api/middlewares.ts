import { authenticate, defineMiddlewares } from "@medusajs/framework/http";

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
      matcher: "/store/orders/:id/manual-payments",
      method: "POST",
      bodyParser: { sizeLimit: "6mb" },
    },
  ],
});
