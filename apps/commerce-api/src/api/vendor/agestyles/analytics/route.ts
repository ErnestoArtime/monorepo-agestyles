import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import {
  AGESTYLES_MANUAL_PAYMENTS_MODULE,
  type ManualPaymentsService,
} from "@agestyles/manual-payments";
import { AGESTYLES_PRODUCT_EVENTS_MODULE } from "@agestyles/product-events";
import {
  buildAnalytics,
  type AnalyticsAgentSale,
  type AnalyticsOrder,
  type StockItem,
  type TrafficEvent,
  type TrafficProduct,
} from "../../../../lib/analytics";
import { buildCupSummary } from "../../../../lib/analytics-cup";
import { analyticsPeriod } from "../../../../lib/analytics-period";
import { orderMoney } from "../../../../lib/order-list";
import { readStoreCurrency } from "../../../../lib/store-currency";
import {
  commissionsService,
  queryGraph,
  resolveCommissionActor,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";

type Request = CommissionRequest & {
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

const DAY = 86_400_000;
const ORDER_FIELDS = [
  "id",
  "display_id",
  "created_at",
  "status",
  "currency_code",
  "metadata",
  "items.product_id",
  "items.product_title",
  "items.title",
  "items.thumbnail",
  "items.quantity",
  "items.unit_price",
  "items.adjustments.amount",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
];

/**
 * «Análisis» of the selected store (AG-39, traffic in AG-59 Fase 6): sales by period against
 * the previous one, best sellers, products without rotation, products running out, open orders
 * by stage, the store's own views and clicks per product, and, for the owner and the store's
 * administration, sales agents and commissions. Read only. The actor is always scoped to the
 * selected store (resolveCommissionActor): a seller only ever sees their own store's traffic.
 */
export async function GET(req: Request, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const orderRight = req.permissions?.orders;
  if (
    !actor.isManager &&
    !(req.permissions_enforced === true && ["view", "edit", "manage"].includes(orderRight ?? ""))
  ) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Store analytics are not allowed.");
  }
  const now = new Date();
  const havana = await import("@agestyles/domain/havana");
  const { from, to, previousFrom, previousTo } = analyticsPeriod(req.query, now, havana);
  // Rotation needs 90 days of history whatever the chosen period.
  const historyFrom = new Date(Math.min(previousFrom.getTime(), now.getTime() - 90 * DAY));

  const query = queryGraph(req);
  const sellerId = actor.sellerId;
  const { data: links } = await query.graph({
    entity: "order_seller",
    fields: ["order_id"],
    filters: { seller_id: sellerId },
  });
  const orderIds = (links as { order_id: string }[]).map((link) => link.order_id);
  const orders = orderIds.length
    ? ((
        await query.graph({
          entity: "order",
          fields: ORDER_FIELDS,
          filters: { id: orderIds, is_draft_order: false },
        })
      ).data as unknown as AnalyticsOrder[])
    : [];

  // How much each one is and whether it was collected, exactly as Pedidos says it.
  const money = new Map(
    (await orderMoney(req.scope, sellerId, havana.havanaDay(previousFrom))).map((row) => [
      row.id,
      row,
    ]),
  );
  for (const order of orders) {
    const known = money.get(order.id);
    if (known) Object.assign(order, { total: known.total, payment: known.payment });
  }

  const service = commissionsService(req);
  // The generated list method is not declared on the service class, so it
  // is reached through its structural shape (AG-59, Fase 6).
  const trafficService = req.scope.resolve(AGESTYLES_PRODUCT_EVENTS_MODULE) as unknown as {
    listProductEvents: (
      filters: Record<string, unknown>,
      options?: Record<string, unknown>,
    ) => Promise<unknown[]>;
  };
  const [agentSales, agents, stockOffers, pendingPayments, trafficEvents] = await Promise.all([
    service.listAgentSales(
      { seller_id: sellerId, created_at: { $gte: historyFrom } },
      { take: 20_000, order: { created_at: "ASC" } },
    ) as unknown as Promise<(AnalyticsAgentSale & { seller_id: string })[]>,
    service.listSalesAgents({ seller_id: sellerId }) as unknown as Promise<
      { id: string; code: string; member_email: string | null }[]
    >,
    query.graph({
      entity: "offer",
      fields: [
        "product_id",
        "product.id",
        "product.title",
        "product.thumbnail",
        "inventory_item_link.required_quantity",
        "inventory_item_link.inventory_item.location_levels.stocked_quantity",
        "inventory_item_link.inventory_item.location_levels.reserved_quantity",
      ],
      filters: { seller_id: sellerId },
    }),
    req.scope
      .resolve<ManualPaymentsService>(AGESTYLES_MANUAL_PAYMENTS_MODULE)
      .listManualPayments({ seller_id: sellerId, status: "pending" })
      .then((rows: unknown[]) => rows.length)
      .catch(() => 0),
    // Own views and clicks of this store in the period (AG-59, Fase 6). A
    // failure here must not take down the whole panel: traffic is empty
    // instead of the sales the store already had.
    trafficService
      .listProductEvents(
        { seller_id: sellerId, created_at: { $gte: from, $lte: to } },
        { take: 20_000, order: { created_at: "ASC" } },
      )
      .then((rows) => rows as unknown as TrafficEvent[])
      .catch(() => [] as TrafficEvent[]),
  ]);

  // Stock of this store's own offers (Mercur keeps one inventory item per offer).
  type OfferStock = {
    product_id?: string | null;
    product?: { id: string; title: string; thumbnail?: string | null } | null;
    inventory_item_link?:
      | {
          required_quantity?: number | null;
          inventory_item?: {
            location_levels?: {
              stocked_quantity?: number | null;
              reserved_quantity?: number | null;
            }[];
          } | null;
        }[]
      | null;
  };
  // Names and photos of the viewed products. Offers cover what the store sells; a product seen
  // without an offer (a draft, one whose offer was removed) is read directly, so it never shows
  // as a nameless «Producto».
  const trafficProducts: TrafficProduct[] = (stockOffers.data as OfferStock[])
    .map((offer): TrafficProduct | null => {
      const product_id = offer.product?.id ?? offer.product_id ?? "";
      if (!product_id) return null;
      return {
        product_id,
        title: offer.product?.title ?? "Producto",
        thumbnail: offer.product?.thumbnail ?? null,
      };
    })
    .filter((item): item is TrafficProduct => item !== null);
  const known = new Set(trafficProducts.map((item) => item.product_id));
  const missing = [
    ...new Set(
      (trafficEvents as { product_id?: string | null }[])
        .map((event) => event.product_id)
        .filter((id): id is string => !!id && !known.has(id)),
    ),
  ];
  if (missing.length) {
    const { data: extra } = await query
      .graph({ entity: "product", fields: ["id", "title", "thumbnail"], filters: { id: missing } })
      .catch(() => ({ data: [] as unknown[] }));
    for (const product of extra as {
      id: string;
      title?: string | null;
      thumbnail?: string | null;
    }[]) {
      trafficProducts.push({
        product_id: product.id,
        title: product.title ?? "Producto",
        thumbnail: product.thumbnail ?? null,
      });
    }
  }

  const stock: StockItem[] = (stockOffers.data as OfferStock[]).map((offer) => {
    const links = offer.inventory_item_link ?? [];
    // An offer made of several items is available as many times as its scarcest item allows.
    const perItem = links.map((link) => {
      const units = (link.inventory_item?.location_levels ?? []).reduce(
        (sum, level) =>
          sum + Number(level.stocked_quantity ?? 0) - Number(level.reserved_quantity ?? 0),
        0,
      );
      return Math.floor(units / Math.max(1, Number(link.required_quantity ?? 1)));
    });
    return {
      product_id: offer.product?.id ?? offer.product_id ?? null,
      title: offer.product?.title ?? "Producto",
      thumbnail: offer.product?.thumbnail ?? null,
      available: perItem.length ? Math.min(...perItem) : 0,
    };
  });

  const inRange = (date: string | Date, start: Date, end: Date) => {
    const t = new Date(date).getTime();
    return t >= start.getTime() && t <= end.getTime();
  };
  const live = orders.filter((order) => order.status !== "canceled");
  const recentSales = [
    ...live
      .filter((order) => inRange(order.created_at, new Date(now.getTime() - 90 * DAY), now))
      .flatMap((order) =>
        (order.items ?? []).map((item) => ({
          product_id: item.product_id ?? "",
          quantity: Number(item.quantity ?? 0),
          at: new Date(order.created_at),
        })),
      ),
    ...agentSales
      .filter(
        (sale) =>
          sale.source === "manual" &&
          sale.status !== "reversed" &&
          inRange(sale.created_at, new Date(now.getTime() - 90 * DAY), now),
      )
      .flatMap((sale) =>
        (sale.lines ?? []).map((line) => ({
          product_id: line.product_id,
          quantity: Number(line.quantity ?? 0),
          at: new Date(sale.created_at),
        })),
      ),
  ].filter((sale) => sale.product_id);

  // Open orders count whatever their date; the period only filters sales.
  const periodOrders = orders.filter((order) => inRange(order.created_at, from, to));
  const previousOrders = orders.filter((order) =>
    inRange(order.created_at, previousFrom, previousTo),
  );

  const result = buildAnalytics({
    from,
    to,
    now,
    dayOf: havana.havanaDay,
    orders: periodOrders,
    previousOrders,
    openOrders: orders,
    agentSales: agentSales.filter((sale) => inRange(sale.created_at, from, to)),
    previousAgentSales: agentSales.filter((sale) =>
      inRange(sale.created_at, previousFrom, previousTo),
    ),
    recentSales,
    stock,
    pendingPayments,
    agents: agents.map((agent) => ({ id: agent.id, name: agent.member_email ?? agent.code })),
    includeAgents: actor.isManager,
    trafficEvents,
    trafficProducts,
  });
  // AG-78: sales in CUP (frozen rate for orders agreed in CUP, equivalent for the rest).
  const rules = await import("@agestyles/domain/currency");
  const currency = await readStoreCurrency(req.scope, sellerId).catch(() => null);
  const cup = buildCupSummary(
    periodOrders as never[],
    currency?.effective ?? null,
    currency?.settings.rounding ?? 5,
    rules.readSettlement,
    rules.cupToCharge,
  );
  // Sold or seen here once, but neither offered nor its own today: nothing to edit (AG-304).
  const gone = new Set(
    [...result.top_products, ...result.traffic.top_products]
      .map(({ product_id }) => product_id)
      .filter((id) => !known.has(id)),
  );
  if (gone.size) {
    const filters = { product_id: [...gone] };
    const own = await Promise.all([
      query.graph({
        entity: "product_seller",
        fields: ["product_id"],
        filters: { ...filters, seller_id: sellerId },
      }),
      query.graph({
        entity: "product_change_action",
        fields: ["product_id"],
        filters: {
          ...filters,
          action: "PRODUCT_ADD",
          product_change: { created_by: sellerId },
        },
      }),
    ]);
    for (const { product_id } of own.flatMap(({ data }) => data)) gone.delete(product_id as string);
  }
  const mark = <T extends { product_id: string }>(list: T[]) =>
    list.map((row) => (gone.has(row.product_id) ? { ...row, gone: true } : row));
  res.json({
    ...result,
    top_products: mark(result.top_products),
    traffic: { ...result.traffic, top_products: mark(result.traffic.top_products) },
    cup,
  });
}
