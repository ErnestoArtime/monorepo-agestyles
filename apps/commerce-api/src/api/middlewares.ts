import { defineMiddlewares } from "@medusajs/framework/http";

export default defineMiddlewares({
  routes: [
    {
      matcher: "/store/orders/:id/manual-payments",
      method: "POST",
      bodyParser: { sizeLimit: "6mb" },
    },
  ],
});
