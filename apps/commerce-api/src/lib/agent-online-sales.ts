import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  AGENT_CODE_METADATA_KEY,
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  commissionForLine,
  normalizeAgentCode,
  onlineSaleLines,
  receivedSaleAdjustment,
  type OnlineSaleLine,
  type CreditedLine,
  type SaleReturn,
  resolveRule,
  reversalEntries,
  roundMoney,
  saleTotal,
  type CommissionRule,
  type LedgerEntry,
  type OrderItemInput,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";
import { orderSellerId } from "./notifications";
import { settleAgentSaleWorkflow, type SettleAgentSaleInput } from "../workflows/settle-agent-sale";

/**
 * AG-06 phase 4: online purchases made with a sales agent's code, and reversals.
 * Decisions in docs/design/AG-06-gestores-y-comisiones.md: online sales earn commission
 * when payment is confirmed. Received returns reverse the corresponding share.
 */

type Scope = Pick<MedusaContainer, "resolve">;

type AgentRecord = {
  id: string;
  seller_id: string;
  member_id: string;
  code: string;
  active: boolean;
};
type SaleRecord = {
  id: string;
  seller_id: string;
  agent_id: string;
  source: "manual" | "online";
  order_id: string | null;
  status: "pending" | "paid" | "reversed";
  currency_code: string;
  lines: OnlineSaleLine[];
  total: number;
  note: string | null;
};

type QueryGraph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

const LOCK_TIMEOUT_SECONDS = 15;

function commissions(scope: Scope) {
  return scope.resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE);
}

function query(scope: Scope) {
  return scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as QueryGraph;
}

function locking(scope: Scope) {
  return scope.resolve(Modules.LOCKING);
}

async function saleById(scope: Scope, id: string): Promise<SaleRecord | null> {
  const [sale] = (await commissions(scope).listAgentSales({ id })) as unknown as SaleRecord[];
  return sale ?? null;
}

async function saleForOrder(scope: Scope, orderId: string): Promise<SaleRecord | null> {
  const [sale] = (await commissions(scope).listAgentSales({
    order_id: orderId,
  })) as unknown as SaleRecord[];
  return sale ?? null;
}

/** Active agent of the given store with that code, or null. */
export async function agentForCode(
  scope: Scope,
  rawCode: unknown,
  sellerId?: string,
): Promise<AgentRecord | null> {
  const code = normalizeAgentCode(rawCode);
  if (!code) return null;
  const [agent] = (await commissions(scope).listSalesAgents({
    code,
    active: true,
  })) as unknown as AgentRecord[];
  if (!agent || (sellerId && agent.seller_id !== sellerId)) return null;
  // Whoever left the team kept earning with their code (AG-203).
  const { data } = await query(scope).graph({
    entity: "seller_member",
    fields: ["id"],
    filters: { seller_id: agent.seller_id, member_id: agent.member_id },
  });
  return data.length ? agent : null;
}

/**
 * When an order is placed with an agent code of its own store, records a pending online
 * sale. Orders of other stores split from the same cart are ignored. Idempotent per order.
 */
export async function recordOnlineAgentSale(scope: Scope, orderId: string) {
  const { data } = await query(scope).graph({
    entity: "order",
    fields: [
      "id",
      "metadata",
      "currency_code",
      "items.id",
      "items.product_id",
      "items.variant_id",
      "items.title",
      "items.product_title",
      "items.variant_sku",
      "items.quantity",
      "items.unit_price",
      "items.adjustments.amount",
    ],
    filters: { id: orderId },
  });
  const order = data[0] as
    | {
        id: string;
        metadata?: Record<string, unknown> | null;
        currency_code: string;
        items?: OrderItemInput[];
      }
    | undefined;
  const code = order?.metadata?.[AGENT_CODE_METADATA_KEY];
  if (!order || !code) return null;
  const sellerId = await orderSellerId(scope, orderId);
  if (!sellerId) return null;
  const agent = await agentForCode(scope, code, sellerId);
  if (!agent) return null;
  const lines = onlineSaleLines(order.items ?? []);
  if (!lines.length) return null;

  return locking(scope).execute(
    `agestyles-agent-order:${orderId}`,
    async () => {
      const existing = await saleForOrder(scope, orderId);
      if (existing) return existing;
      return commissions(scope).createAgentSales({
        seller_id: sellerId,
        agent_id: agent.id,
        source: "online",
        order_id: orderId,
        payment_method: "online",
        status: "pending",
        currency_code: order.currency_code,
        total: saleTotal(lines),
        lines,
        note: null,
      } as never);
    },
    { timeout: LOCK_TIMEOUT_SECONDS },
  );
}

/** The store took units out of an order nobody has paid (AG-251): they earn no commission. */
export async function refreshOnlineAgentSale(scope: Scope, orderId: string) {
  const found = await saleForOrder(scope, orderId);
  if (!found || found.status !== "pending") return;
  await locking(scope).execute(
    `agestyles-agent:${found.agent_id}`,
    async () => {
      const sale = await saleById(scope, found.id);
      if (!sale || sale.status !== "pending") return;
      const { data } = await query(scope).graph({
        entity: "order",
        fields: [
          "id",
          "items.id",
          "items.product_id",
          "items.variant_id",
          "items.title",
          "items.product_title",
          "items.variant_sku",
          "items.quantity",
          "items.unit_price",
          "items.adjustments.amount",
        ],
        filters: { id: orderId },
      });
      const lines = onlineSaleLines((data[0]?.items ?? []) as OrderItemInput[]);
      await commissions(scope).updateAgentSales({
        id: sale.id,
        lines,
        total: saleTotal(lines),
      } as never);
    },
    { timeout: LOCK_TIMEOUT_SECONDS },
  );
}

/** Units of each product the agent already sold in paid sales (for cumulative thresholds). */
async function unitsSoldByAgent(scope: Scope, agentId: string) {
  const sales = (await commissions(scope).listAgentSales({
    agent_id: agentId,
    status: "paid",
  })) as unknown as SaleRecord[];
  const units = new Map<string, number>();
  for (const sale of sales) {
    for (const line of sale.lines ?? []) {
      units.set(line.product_id, (units.get(line.product_id) ?? 0) + Number(line.quantity));
    }
  }
  return units;
}

/** The order's payment was confirmed: the pending online sale earns its commission. */
export async function creditOnlineAgentSale(scope: Scope, orderId: string) {
  // The payment may be confirmed before the order.placed subscriber ran (auto-capture).
  const found =
    (await saleForOrder(scope, orderId)) ??
    ((await recordOnlineAgentSale(scope, orderId)) as unknown as SaleRecord | null);
  if (!found || found.status !== "pending") return null;
  return locking(scope).execute(
    `agestyles-agent:${found.agent_id}`,
    async () => {
      const sale = await saleById(scope, found.id);
      if (!sale || sale.status !== "pending") return null;
      const rules = (
        (await commissions(scope).listCommissionRules({
          seller_id: sale.seller_id,
        })) as unknown as CommissionRule[]
      ).map((rule) => ({ ...rule, value: Number(rule.value) }));
      const unitsSold = await unitsSoldByAgent(scope, sale.agent_id);
      const entries: (LedgerEntry & Record<string, unknown>)[] = [];
      const lines = sale.lines.map((line) => {
        const commission = commissionForLine(
          resolveRule(rules, line.product_id),
          {
            product_id: line.product_id,
            quantity: Number(line.quantity),
            unit_price: Number(line.unit_price),
            discount: Number(line.discount ?? 0),
          },
          unitsSold.get(line.product_id) ?? 0,
        );
        unitsSold.set(
          line.product_id,
          (unitsSold.get(line.product_id) ?? 0) + Number(line.quantity),
        );
        if (commission.amount > 0) {
          entries.push({
            seller_id: sale.seller_id,
            agent_id: sale.agent_id,
            kind: "earned",
            amount: commission.amount,
            currency_code: sale.currency_code,
            product_id: line.product_id,
            units: Number(line.quantity),
          });
        }
        return { ...line, commission: commission.amount, rule_id: commission.rule_id };
      });
      // A receipt can precede this payment event. Commit earned and reversed
      // together so a withdrawal never sees a transient gross balance.
      const adjustment = await returnedUnits(scope, sale, lines, entries);
      const next = adjustment?.next ?? { status: "paid", lines };
      const { result } = await settleAgentSaleWorkflow(scope as MedusaContainer).run({
        input: {
          sale_id: sale.id,
          previous: { status: sale.status, lines: sale.lines, total: Number(sale.total) },
          next,
          entries: [...entries, ...(adjustment?.entries ?? [])],
        },
      });
      return {
        sale: result.sale,
        commission: roundMoney(next.lines.reduce((sum, line) => sum + line.commission, 0)),
      };
    },
    { timeout: LOCK_TIMEOUT_SECONDS },
  );
}

/**
 * Reverses a sale: appends `reversed` entries for whatever it earned and was not reversed
 * yet, and marks it reversed. Stock is not touched here; returned goods are registered as
 * an «alta» in Movimientos. Idempotent.
 */
export async function reverseAgentSale(
  scope: Scope,
  saleId: string,
  options: { note?: string | null; by?: string } = {},
) {
  const found = await saleById(scope, saleId);
  if (!found) return null;
  return locking(scope).execute(
    `agestyles-agent:${found.agent_id}`,
    async () => {
      const sale = await saleById(scope, saleId);
      if (!sale) return null;
      if (sale.status === "reversed") return { sale, reversed: 0 };
      const ledger = (await commissions(scope).listCommissionEntries({
        sale_id: sale.id,
      })) as unknown as LedgerEntry[];
      const entries = reversalEntries(ledger).map((entry) => ({
        ...entry,
        seller_id: sale.seller_id,
        agent_id: sale.agent_id,
        currency_code: sale.currency_code,
      }));
      const note = options.note
        ? [sale.note, `Anulada: ${options.note}`].filter(Boolean).join(" · ").slice(0, 600)
        : sale.note;
      const { result } = await settleAgentSaleWorkflow(scope as MedusaContainer).run({
        input: {
          sale_id: sale.id,
          previous: {
            status: sale.status,
            note: sale.note,
            reversed_by: null,
            reversed_at: null,
          },
          next: {
            status: "reversed",
            note,
            reversed_by: options.by ?? null,
            reversed_at: new Date(),
          },
          entries,
        },
      });
      return {
        sale: result.sale,
        reversed: roundMoney(entries.reduce((sum, entry) => sum + entry.amount, 0)),
      };
    },
    { timeout: LOCK_TIMEOUT_SECONDS },
  );
}

/**
 * The payment that earned the commission was voided (AG-251): what it earned is reversed and the
 * sale waits for a payment again, so collecting the order later credits it once more.
 */
export async function uncreditOnlineAgentSale(scope: Scope, orderId: string) {
  const found = await saleForOrder(scope, orderId);
  if (!found || found.status !== "paid") return null;
  return locking(scope).execute(
    `agestyles-agent:${found.agent_id}`,
    async () => {
      const sale = await saleById(scope, found.id);
      if (!sale || sale.status !== "paid") return null;
      const ledger = (await commissions(scope).listCommissionEntries({
        sale_id: sale.id,
      })) as unknown as LedgerEntry[];
      const { result } = await settleAgentSaleWorkflow(scope as MedusaContainer).run({
        input: {
          sale_id: sale.id,
          previous: { status: sale.status },
          next: { status: "pending" },
          entries: reversalEntries(ledger).map((entry) => ({
            ...entry,
            seller_id: sale.seller_id,
            agent_id: sale.agent_id,
            currency_code: sale.currency_code,
          })),
        },
      });
      return result.sale;
    },
    { timeout: LOCK_TIMEOUT_SECONDS },
  );
}

/** Reverses the online sale of a canceled order, if there is one. */
export async function reverseOnlineAgentSale(scope: Scope, orderId: string) {
  const sale = await saleForOrder(scope, orderId);
  if (!sale || sale.status === "reversed") return null;
  return reverseAgentSale(scope, sale.id, { note: "pedido cancelado" });
}

/** Order of a captured Medusa payment (through its payment collection), or null. */
export async function orderIdForPayment(scope: Scope, paymentId: string): Promise<string | null> {
  try {
    const { data } = await query(scope).graph({
      entity: "payment",
      fields: ["id", "payment_collection.order.id"],
      filters: { id: paymentId },
    });
    const payment = data[0] as
      { payment_collection?: { order?: { id?: string } | null } } | undefined;
    return payment?.payment_collection?.order?.id ?? null;
  } catch {
    // A payment outside an order (or a link this Medusa version does not expose) is not ours.
    return null;
  }
}

/** Called inside the order lock shared with recordOnlineAgentSale. */
export async function withReturnAgentLock<T>(
  scope: Scope,
  orderId: string,
  sellerId: string,
  receive: (saleId: string | null) => Promise<T>,
) {
  const sale = await saleForOrder(scope, orderId);
  if (!sale) return receive(null);
  if (sale.source !== "online" || sale.seller_id !== sellerId)
    throw new Error("La venta no pertenece a la tienda del pedido.");
  return locking(scope).execute(`agestyles-agent:${sale.agent_id}`, () => receive(sale.id), {
    timeout: LOCK_TIMEOUT_SECONDS,
  });
}

type Receipt = { return_id: string; item_id: string; quantity: number };

async function returnedUnits(
  scope: Scope,
  sale: SaleRecord,
  lines: CreditedLine[],
  ledger: LedgerEntry[],
  expected?: Receipt,
) {
  const { data } = await query(scope).graph({
    entity: "return",
    fields: ["id", "status", "items.item_id", "items.received_quantity"],
    filters: { order_id: sale.order_id },
  });
  const receipts = data as SaleReturn[];
  if (
    expected &&
    !receipts.some(
      (r) =>
        r.id === expected.return_id &&
        r.status === "received" &&
        r.items.some(
          (i) =>
            i.item_id === expected.item_id && Number(i.received_quantity) === expected.quantity,
        ),
    )
  )
    throw new Error("No se pudo confirmar la recepción de las unidades.");
  if (!receipts.length) return null;
  let legacyItems: OrderItemInput[] = [];
  if (lines.some((line) => !line.item_id)) {
    const { data: orders } = await query(scope).graph({
      entity: "order",
      fields: [
        "items.id",
        "items.product_id",
        "items.variant_id",
        "items.unit_price",
        "items.quantity",
      ],
      filters: { id: sale.order_id },
    });
    legacyItems = orders[0]?.items as OrderItemInput[];
  }
  const adjustment = receivedSaleAdjustment(lines, receipts, ledger, legacyItems);
  if (!adjustment) return null;
  const { entries, ...next } = adjustment;
  return {
    next,
    entries: entries.map((entry) => ({
      ...entry,
      seller_id: sale.seller_id,
      agent_id: sale.agent_id,
      currency_code: sale.currency_code,
    })),
  };
}

/** Re-read under the agent lock after Mercur has confirmed receipt and adjusted stock. */
export async function agentReturnSettlement(
  scope: Scope,
  input: Receipt & { sale_id: string | null },
): Promise<SettleAgentSaleInput | null> {
  if (!input.sale_id) return null;
  const sale = await saleById(scope, input.sale_id);
  if (!sale || sale.status !== "paid") return null;
  const ledger = await commissions(scope).listCommissionEntries({
    seller_id: sale.seller_id,
    agent_id: sale.agent_id,
    sale_id: sale.id,
  });
  const adjustment = await returnedUnits(
    scope,
    sale,
    sale.lines as CreditedLine[],
    ledger as unknown as LedgerEntry[],
    input,
  );
  if (!adjustment) return null;
  return {
    sale_id: sale.id,
    previous: { status: sale.status, lines: sale.lines, total: Number(sale.total) },
    ...adjustment,
  };
}
