import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { applyMovement, MovementValidationError } from "@agestyles/inventory-movements";
import {
  commissionForLine,
  parseAgentSaleInput,
  resolveRule,
  roundMoney,
  type CommissionRule,
  parseSalesFilters,
  salesServiceFilters,
} from "@agestyles/sales-commissions";
import {
  asInvalidData,
  commissionsService,
  queryGraph,
  saleAttribution,
  resolveCommissionActor,
  scopedAgentId,
  toNumber,
  type CommissionRequest,
} from "../../../../lib/vendor-commissions";
import { withProductStockLocks } from "../../../../lib/catalog-restock";
import { recordAgentSaleWorkflow } from "../../../../workflows/record-agent-sale";

import { saleTitle } from "../../../../lib/sale-title";
import { agentNames } from "../../../../lib/manual-sales";
import { manualCatalog, saleItems } from "../../../../lib/manual-catalog";
import {
  saleCustomer,
  tillCustomers,
  type CustomersRequest,
} from "../../../../lib/store-customers";
import { parseSaleCustomer } from "../../../../lib/store-customers-rules";
type SaleLine = { product_id: string; quantity: number };
type RecordedSale = { agent_id: string; lines: { commission?: unknown }[] };

/**
 * Agents list their own sales; managers list the store's, optionally for one agent.
 * Optional filters: `from`/`to` (YYYY-MM-DD, days of La Habana), `payment_method` and `order_id`.
 */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const agentId = scopedAgentId(actor, req.query.agent_id);
  if (req.query.view === "catalog") {
    // An agent without access to the orders does not get the buyers either.
    const { permissions, permissions_enforced: enforced } = req as CustomersRequest;
    const seesBuyers =
      actor.isManager ||
      (enforced === true && ["view", "edit", "manage"].includes(permissions?.orders ?? ""));
    const [offers, customers] = await Promise.all([
      manualCatalog(queryGraph(req), actor.sellerId),
      seesBuyers ? tillCustomers(req.scope, actor.sellerId) : [],
    ]);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ offers, customers });
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const orderId = typeof req.query.order_id === "string" ? req.query.order_id : "";
  const filters = parseSalesFilters(req.query as Record<string, unknown>);
  const [sales, count] = await commissionsService(req).listAndCountAgentSales(
    {
      ...salesServiceFilters(actor.sellerId, filters, agentId),
      ...(orderId ? { order_id: orderId } : {}),
    },
    { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset },
  );
  // The sheet of an order says which agent brought it (AG-304).
  const names = orderId ? await agentNames(req, actor) : null;
  res.json({
    agent_sales: names
      ? sales.map((sale) => ({ ...sale, agent_name: names(sale.agent_id) }))
      : sales,
    count,
    limit,
    offset,
  });
}

/** A sale the agent made outside the online store (shop, WhatsApp…), paid in cash or by transfer. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const actor = await resolveCommissionActor(req);
  const input = asInvalidData(() => parseAgentSaleInput(req.body));
  const customer = parseSaleCustomer((req.body as { customer?: unknown }).customer);
  // The phone may have changed hands while the sale waited to be sent (AG-226).
  if (input.member_id && input.member_id !== actor.memberId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Esta venta es de otra persona.");
  }
  const service = commissionsService(req);
  // The app repeats an attempt whose answer was lost: give it the sale already recorded, even if
  // its products or its agent are gone since then.
  const findRecorded = async () => {
    if (!input.request_id) return null;
    const [sale] = (await service.listAgentSales({
      seller_id: actor.sellerId,
      request_id: input.request_id,
    })) as unknown as RecordedSale[];
    if (!sale) return null;
    if (
      !actor.isManager &&
      sale.agent_id !== actor.agent?.id &&
      sale.agent_id !== "member:" + actor.memberId
    ) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Otra persona de la tienda ya registró esta venta.",
      );
    }
    return {
      sale,
      commission: roundMoney(
        (sale.lines ?? []).reduce((sum, line) => sum + toNumber(line.commission), 0),
      ),
    };
  };
  const recorded = await findRecorded();
  if (recorded) {
    return res.status(201).json({ agent_sale: recorded.sale, commission: recorded.commission });
  }
  const agent = await saleAttribution(
    req,
    actor,
    (req.body as { agent_id?: unknown } | null)?.agent_id,
  );
  // A direct sale has no agent account or commission balance. Keep the member attribution.
  const agentId = agent?.id ?? "member:" + actor.memberId;
  const query = queryGraph(req);

  const [offerRows, { data: ownedLocations }, { data: locations }] = await Promise.all([
    saleItems(
      query,
      actor.sellerId,
      input.lines.map((line) => line.offer_id),
    ),
    query.graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id"],
      filters: { seller_id: actor.sellerId, stock_location_id: input.location_id },
    }),
    query.graph({
      entity: "stock_location",
      fields: ["id", "name"],
      filters: { id: input.location_id },
    }),
  ]);
  if (!ownedLocations.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "The stock location was not found for this seller.",
    );
  }
  const offers = new Map(offerRows.map((offer) => [offer.id, offer]));
  const lines = input.lines.map((line) => {
    const offer = offers.get(line.offer_id);
    if (!offer || offer.seller_id !== actor.sellerId) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "A product of the sale was not found in this store.",
      );
    }
    const links = Array.isArray(offer.inventory_item_link)
      ? offer.inventory_item_link
      : offer.inventory_item_link
        ? [offer.inventory_item_link]
        : [];
    if (links.length !== 1 || Number(links[0].required_quantity ?? 1) !== 1) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Solo se pueden registrar productos con un único artículo de inventario.",
      );
    }
    return { ...line, offer, inventory_item_id: links[0].inventory_item_id };
  });

  if (new Set(lines.map((line) => line.inventory_item_id)).size !== lines.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Dos variantes comparten el mismo artículo de inventario.",
    );
  }
  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "title", "sku"],
    filters: { id: lines.map((line) => line.inventory_item_id) },
  });
  const itemInfo = new Map(
    (items as { id: string; title?: string | null; sku?: string | null }[]).map((item) => [
      item.id,
      item,
    ]),
  );
  const locationName = (locations[0] as { name?: string } | undefined)?.name ?? null;
  // Reports and the stock history go by the time of the sale; `updated_at` keeps when it arrived.
  const soldAt = input.sold_at ? { created_at: input.sold_at.toISOString() } : {};
  const waited = !!input.sold_at && Date.now() - input.sold_at.getTime() > 60_000;

  const inventory = req.scope.resolve(Modules.INVENTORY);
  const locking = req.scope.resolve(Modules.LOCKING);
  const lockKeys = [
    `agestyles-agent:${agentId}`,
    ...(input.request_id ? [`agestyles-sale:${actor.sellerId}:${input.request_id}`] : []),
    ...lines.map((line) => `agestyles-inventory:${line.inventory_item_id}:${input.location_id}`),
  ];

  const result = await locking.execute(
    lockKeys,
    async () => {
      const already = await findRecorded();
      if (already) return already;
      const rules = (await service.listCommissionRules({
        seller_id: actor.sellerId,
      })) as unknown as CommissionRule[];
      const previousSales = (await service.listAgentSales({
        agent_id: agentId,
        status: "paid",
      })) as unknown as { lines: SaleLine[] }[];
      const unitsSold = new Map<string, number>();
      for (const sale of previousSales) {
        for (const line of sale.lines ?? []) {
          unitsSold.set(
            line.product_id,
            (unitsSold.get(line.product_id) ?? 0) + Number(line.quantity),
          );
        }
      }

      const stock: { inventory_item_id: string; location_id: string; stocked_quantity: number }[] =
        [];
      const movements: Record<string, unknown>[] = [];
      const entries: { amount: number; [key: string]: unknown }[] = [];
      const saleLines: { quantity: number; unit_price: number; [key: string]: unknown }[] = [];
      for (const line of lines) {
        const [level] = await inventory.listInventoryLevels({
          inventory_item_id: line.inventory_item_id,
          location_id: input.location_id,
        });
        if (!level) {
          throw new MedusaError(
            MedusaError.Types.NOT_FOUND,
            "A product has no stock at that location.",
          );
        }
        let effect: ReturnType<typeof applyMovement>;
        try {
          effect = applyMovement(
            { type: "venta", quantity: line.quantity },
            { stocked: Number(level.stocked_quantity), reserved: Number(level.reserved_quantity) },
          );
        } catch (error) {
          if (error instanceof MovementValidationError) {
            const title = itemInfo.get(line.inventory_item_id)?.title ?? "un producto";
            throw new MedusaError(MedusaError.Types.INVALID_DATA, `${title}: ${error.message}`);
          }
          throw error;
        }
        const productId = line.offer.product_id;
        const rule = agent ? resolveRule(rules, productId) : null;
        const commission = commissionForLine(
          rule ? { ...rule, value: Number(rule.value) } : null,
          { product_id: productId, quantity: line.quantity, unit_price: line.unit_price },
          unitsSold.get(productId) ?? 0,
        );
        unitsSold.set(productId, (unitsSold.get(productId) ?? 0) + line.quantity);
        const info = itemInfo.get(line.inventory_item_id);
        const lineTitle = line.offer.product?.title
          ? saleTitle(line.offer.product.title, line.offer.product_variant?.title)
          : (info?.title ?? null);
        stock.push({
          inventory_item_id: line.inventory_item_id,
          location_id: input.location_id,
          stocked_quantity: effect.after,
        });
        movements.push({
          seller_id: actor.sellerId,
          inventory_item_id: line.inventory_item_id,
          location_id: input.location_id,
          type: "venta",
          delta: effect.delta,
          quantity_before: effect.before,
          quantity_after: effect.after,
          reason:
            (agent ? `Venta del gestor ${agent.code}` : "Venta directa") +
            (waited ? " · hecha sin conexión" : ""),
          actor_id: actor.memberId,
          actor_email: actor.agent?.member_email ?? null,
          title: lineTitle,
          sku: info?.sku ?? line.offer.sku ?? null,
          location_name: locationName,
          ...soldAt,
        });
        saleLines.push({
          offer_id: line.offer.id.startsWith("draft:") ? null : line.offer.id,
          inventory_item_id: line.inventory_item_id,
          // Where its units go back if the sale is annulled (AG-252).
          location_id: input.location_id,
          product_id: productId,
          variant_id: line.offer.variant_id,
          title: lineTitle,
          sku: info?.sku ?? line.offer.sku ?? null,
          quantity: line.quantity,
          unit_price: line.unit_price,
          commission: commission.amount,
          rule_id: commission.rule_id,
        });
        if (commission.amount > 0) {
          entries.push({
            seller_id: actor.sellerId,
            agent_id: agentId,
            kind: "earned",
            amount: commission.amount,
            currency_code: "usd",
            product_id: productId,
            units: line.quantity,
          });
        }
      }
      const total = roundMoney(
        saleLines.reduce((sum, line) => sum + line.quantity * line.unit_price, 0),
      );
      const { result: created } = await withProductStockLocks(
        req.scope,
        saleLines.map((line) => line.product_id),
        async () =>
          recordAgentSaleWorkflow(req.scope).run({
            input: {
              stock,
              movements,
              sale: {
                seller_id: actor.sellerId,
                agent_id: agentId,
                source: "manual",
                order_id: null,
                payment_method: input.payment_method,
                status: "paid",
                currency_code: "usd",
                total,
                lines: saleLines,
                note: input.note,
                request_id: input.request_id,
                buyer_key: await saleCustomer(req.scope, actor.sellerId, customer),
                ...soldAt,
              },
              entries,
            },
          }),
      );
      return {
        sale: created.sale,
        commission: roundMoney(entries.reduce((sum, entry) => sum + toNumber(entry.amount), 0)),
      };
    },
    { timeout: 15 },
  );
  res.status(201).json({ agent_sale: result.sale, commission: result.commission });
}
