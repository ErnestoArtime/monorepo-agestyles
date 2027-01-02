import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  reversalEntries,
  roundMoney,
  type LedgerEntry,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";
import { withInventoryStockLocks } from "./catalog-restock";
import { cancelManualSaleWorkflow } from "../workflows/cancel-manual-sale";
import { parseOrderListQuery } from "./order-list-rules";
import { plain } from "./order-list";
import { CUSTOMERS, saleBuyer } from "./store-customers";
import {
  commissionsService,
  queryGraph,
  requireAgent,
  type CommissionActor,
  type CommissionRequest,
} from "./vendor-commissions";

/**
 * Manual sales one by one (AG-252): any plan can open and annul them, also those without sales
 * agents.
 */
export type ManualSale = {
  id: string;
  seller_id: string;
  agent_id: string;
  source: "manual" | "online";
  payment_method: string;
  status: "pending" | "paid" | "reversed";
  currency_code: string;
  total: number | string;
  created_at: string | Date;
  note: string | null;
  buyer_key: string | null;
  reversed_by: string | null;
  reversed_at: string | Date | null;
  restocked: boolean;
  lines: {
    inventory_item_id: string;
    /** Absent in what was sold before AG-252. */
    location_id?: string;
    title: string | null;
    sku: string | null;
    quantity: number;
    unit_price: number;
    commission?: number;
  }[];
};

const sales = (scope: MedusaContainer) =>
  scope.resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE);
const movements = (scope: MedusaContainer) =>
  scope.resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE);

export async function findManualSale(
  scope: MedusaContainer,
  sellerId: string,
  id: string,
): Promise<ManualSale> {
  const [sale] = (await sales(scope).listAgentSales({
    id,
    seller_id: sellerId,
    source: "manual",
  })) as unknown as ManualSale[];
  if (!sale) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa venta no es de tu tienda.");
  return sale;
}

/** Only the managers see the sales of the others. */
export const ownSales = (actor: CommissionActor) =>
  actor.isManager ? {} : { agent_id: [requireAgent(actor).id, `member:${actor.memberId}`] };

/**
 * Manual sales page by page, with the same search and filters as the online orders (AG-304). A
 * manual sale is born delivered and collected; once annulled it is a canceled one.
 */
export async function listManualSales(
  scope: MedusaContainer,
  actor: CommissionActor,
  raw: Record<string, unknown>,
  limit: number,
) {
  const { q, digits, from, to, stages, payments, offset } = parseOrderListQuery(raw);
  const own = ownSales(actor).agent_id;
  const { rows } = await (
    scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as {
      raw(sql: string, values: Record<string, unknown>): Promise<{ rows: Record<string, any>[] }>;
    }
  ).raw(
    `${CUSTOMERS}, found as (
      select s.id, s.agent_id, s.created_at, s.payment_method, s.status, s.total, s.lines,
        c.name as customer
      from agestyles_agent_sale s left join customers c on c.buyer_key = s.buyer_key
      where s.seller_id = :seller and s.source = 'manual' and s.deleted_at is null
        and (:own = '' or s.agent_id = any(string_to_array(:own, ',')))
        and (case when s.status = 'reversed' then cast(:reversed as boolean)
          else cast(:kept as boolean) end)
        and (cast(:from as date) is null
          or (s.created_at at time zone 'America/Havana')::date >= cast(:from as date))
        and (cast(:to as date) is null
          or (s.created_at at time zone 'America/Havana')::date <= cast(:to as date))
        and (:q = '' or strpos(${plain("c.name")}, :q) > 0
          or (:digits <> '' and s.buyer_key ~ '^[0-9]' and strpos(s.buyer_key, :digits) > 0)
          or exists (select 1 from jsonb_array_elements(s.lines) line
            where strpos(${plain("concat_ws(' ', line->>'title', line->>'sku')")}, :q) > 0))
    )
    select page.*, tally.count from (select count(*)::int as count from found) tally
    left join lateral (
      select * from found order by created_at desc, id desc limit :limit offset :offset
    ) page on true`,
    {
      seller: actor.sellerId,
      own: own?.join(",") ?? "",
      kept: (!stages || stages.includes("delivered")) && (!payments || payments.includes("paid")),
      reversed:
        (!stages || stages.includes("canceled")) && (!payments || payments.includes("none")),
      from,
      to,
      q,
      digits,
      limit,
      offset,
    },
  );
  return { rows: rows.filter(({ id }) => id), count: Number(rows[0]?.count ?? 0), offset };
}

export async function memberEmail(req: CommissionRequest, id: string): Promise<string | null> {
  const { data } = await queryGraph(req).graph({
    entity: "member",
    fields: ["id", "email"],
    filters: { id },
  });
  return (data[0]?.email as string | undefined) ?? null;
}

/** Who each sale is of, in words. */
export async function agentNames(req: CommissionRequest, actor: CommissionActor) {
  const agents = (await commissionsService(req).listSalesAgents({
    seller_id: actor.sellerId,
  })) as unknown as { id: string; member_email: string | null; code: string }[];
  const names = new Map(agents.map(({ id, member_email, code }) => [id, member_email ?? code]));
  return (id: string) => names.get(id) ?? (id.startsWith("member:") ? "Venta directa" : "Gestor");
}

export async function manualSaleDetail(req: CommissionRequest, actor: CommissionActor, id: string) {
  const own = ownSales(actor).agent_id;
  const sale = await findManualSale(req.scope, actor.sellerId, id);
  if (own && !own.includes(sale.agent_id))
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa venta no es tuya.");
  const [names, customer, reversedBy] = await Promise.all([
    agentNames(req, actor),
    sale.buyer_key ? saleBuyer(req.scope, actor.sellerId, sale.buyer_key) : null,
    sale.reversed_by ? memberEmail(req, sale.reversed_by) : null,
  ]);
  return {
    id: sale.id,
    seller: names(sale.agent_id),
    has_agent: !sale.agent_id.startsWith("member:"),
    created_at: sale.created_at,
    payment_method: sale.payment_method,
    status: sale.status,
    currency_code: sale.currency_code,
    total: Number(sale.total),
    note: sale.note,
    lines: sale.lines.map(({ title, sku, quantity, unit_price, commission }) => ({
      title,
      sku,
      quantity: Number(quantity),
      unit_price: Number(unit_price),
      commission: Number(commission ?? 0),
    })),
    customer,
    reversed_at: sale.reversed_at,
    reversed_by: reversedBy,
    restocked: sale.restocked,
    can_cancel: actor.isManager && sale.status !== "reversed",
  };
}

/** The warehouse each line left. An older sale did not keep it, but its movement did. */
async function linesWithLocation(scope: MedusaContainer, sale: ManualSale) {
  const at = new Date(sale.created_at).getTime();
  return Promise.all(
    sale.lines.map(async (line) => {
      if (line.location_id) return { ...line, location_id: line.location_id };
      const written = (await movements(scope).listInventoryMovements({
        seller_id: sale.seller_id,
        inventory_item_id: line.inventory_item_id,
        type: "venta",
        created_at: { $gte: new Date(at - 15_000), $lte: new Date(at + 15_000) },
      })) as unknown as { location_id: string; delta: number }[];
      const places = new Set(
        written
          .filter(({ delta }) => Number(delta) === -Number(line.quantity))
          .map(({ location_id }) => location_id),
      );
      if (places.size !== 1)
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `No consta de qué almacén salió «${line.title ?? "un producto"}». Anula la venta sin devolver las unidades y regístralas como alta en Movimientos.`,
        );
      return { ...line, location_id: [...places][0] };
    }),
  );
}

/**
 * Annuls a manual sale once: a second request, at the same time or later, gets the sale as the
 * first one left it. The history stays: the sale is marked and what it changed is written again
 * the other way round.
 */
export async function cancelManualSale(
  scope: MedusaContainer,
  sellerId: string,
  id: string,
  {
    actor,
    note,
    restock,
  }: { actor: { id: string; email: string | null }; note: string | null; restock: boolean },
) {
  const found = await findManualSale(scope, sellerId, id);
  if (found.status === "reversed") return { sale: found, reversed: 0 };
  // What was sold and where from never changes, so it can be read before the locks it names.
  const lines = restock ? await linesWithLocation(scope, found) : [];
  return scope.resolve(Modules.LOCKING).execute(
    [
      `agestyles-agent:${found.agent_id}`,
      ...lines.map((line) => `agestyles-inventory:${line.inventory_item_id}:${line.location_id}`),
    ],
    async () => {
      const sale = await findManualSale(scope, sellerId, id);
      if (sale.status === "reversed") return { sale, reversed: 0 };
      const stock: { inventory_item_id: string; location_id: string; stocked_quantity: number }[] =
        [];
      const history: Record<string, unknown>[] = [];
      for (const [index, line] of lines.entries()) {
        const place = { inventory_item_id: line.inventory_item_id, location_id: line.location_id };
        const [level] = await scope.resolve(Modules.INVENTORY).listInventoryLevels(place);
        if (!level)
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `«${line.title ?? "Un producto"}» ya no está en el inventario de ese almacén. Anula la venta sin devolver las unidades.`,
          );
        const before = Number(level.stocked_quantity);
        const after = before + Number(line.quantity);
        stock.push({ ...place, stocked_quantity: after });
        history.push({
          ...place,
          seller_id: sellerId,
          type: "alta",
          delta: Number(line.quantity),
          quantity_before: before,
          quantity_after: after,
          reason: ["Venta manual anulada", note].filter(Boolean).join(" · ").slice(0, 300),
          actor_id: actor.id,
          actor_email: actor.email,
          title: line.title,
          sku: line.sku,
          // The database refuses the same line twice, whatever happens above.
          request_id: `${sale.id}:${index}`,
        });
      }
      const { data: places } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "stock_location",
        fields: ["id", "name"],
        filters: { id: stock.map(({ location_id }) => location_id) },
      });
      for (const row of history)
        row.location_name = places.find(({ id }) => id === row.location_id)?.name ?? null;
      const ledger = (await sales(scope).listCommissionEntries({
        sale_id: sale.id,
      })) as unknown as LedgerEntry[];
      const entries = reversalEntries(ledger).map((entry) => ({
        ...entry,
        seller_id: sale.seller_id,
        agent_id: sale.agent_id,
        currency_code: sale.currency_code,
      }));
      const { result } = await withInventoryStockLocks(
        scope,
        lines.map((line) => line.inventory_item_id),
        async () =>
          cancelManualSaleWorkflow(scope).run({
            input: {
              sale_id: sale.id,
              stock,
              movements: history,
              previous: {
                status: sale.status,
                note: sale.note,
                reversed_by: null,
                reversed_at: null,
                restocked: false,
              },
              next: {
                status: "reversed",
                note: note
                  ? [sale.note, `Anulada: ${note}`].filter(Boolean).join(" · ").slice(0, 600)
                  : sale.note,
                reversed_by: actor.id,
                reversed_at: new Date(),
                restocked: restock,
              },
              entries,
            },
          }),
      );
      return {
        sale: result as unknown as ManualSale,
        reversed: roundMoney(entries.reduce((sum, { amount }) => sum + amount, 0)),
      };
    },
    { timeout: 15 },
  );
}
