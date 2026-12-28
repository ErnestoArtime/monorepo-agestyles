import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  AGESTYLES_MANUAL_PAYMENTS_MODULE,
  type ManualPaymentsService,
} from "@agestyles/manual-payments";
import { catalogRequests } from "../../../../lib/catalog-requests";
import {
  buildPlatformOverview,
  type OverviewOrder,
  type OverviewSeller,
} from "../../../../lib/platform-overview";

type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

/**
 * Resumen global del marketplace para la administración (solo lectura): pedidos y ventas del
 * período frente al anterior, tiendas por estado, productos por estado, pagos por verificar y
 * las tiendas que más venden. Las rutas `/admin` exigen una sesión de administración.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const requested = Number(req.query.days);
  const days = [7, 30, 90].includes(requested) ? requested : 30;
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

  const [links, sellers, products, pending, catalogs] = await Promise.all([
    query.graph({
      entity: "order_seller",
      fields: [
        "seller_id",
        "order.status",
        "order.currency_code",
        "order.created_at",
        "order.items.quantity",
        "order.items.unit_price",
        "order.items.adjustments.amount",
      ],
      pagination: { take: 20_000 },
    }),
    query.graph({ entity: "seller", fields: ["id", "name", "status"] }),
    query.graph({ entity: "product", fields: ["status"], pagination: { take: 20_000 } }),
    req.scope
      .resolve<ManualPaymentsService>(AGESTYLES_MANUAL_PAYMENTS_MODULE)
      .listManualPayments({ status: "pending" })
      .then((rows: unknown[]) => rows.length)
      .catch(() => 0),
    catalogRequests(req.scope)
      .countWaiting()
      .catch(() => 0),
  ]);

  const orders: OverviewOrder[] = (
    links.data as {
      seller_id: string;
      order?: {
        status: string;
        currency_code: string;
        created_at: string;
        items?: OverviewOrder["items"];
      } | null;
    }[]
  )
    .filter((link) => link.order)
    .map((link) => ({
      seller_id: link.seller_id,
      status: link.order!.status,
      currency_code: link.order!.currency_code,
      created_at: link.order!.created_at,
      items: link.order!.items ?? [],
    }));
  const productsByStatus: Record<string, number> = {};
  for (const product of products.data as { status: string }[]) {
    productsByStatus[product.status] = (productsByStatus[product.status] ?? 0) + 1;
  }
  res.json({
    pending_catalogs: catalogs,
    ...buildPlatformOverview({
      orders,
      sellers: (sellers.data as { id: string; name: string; status?: string }[]).map(
        (seller): OverviewSeller => ({
          id: seller.id,
          name: seller.name,
          status: seller.status ?? "unknown",
        }),
      ),
      productsByStatus,
      pendingPayments: pending,
      now: new Date(),
      days,
    }),
  });
}
