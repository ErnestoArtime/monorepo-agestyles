import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import type { SettlementSnapshot } from "@agestyles/domain/currency" with {
  "resolution-mode": "import",
};
import { readStoreCurrency } from "./store-currency";

/**
 * AG-78 phase 2: paying an order in CUP. The amount is calculated once with the store's rate and
 * frozen in the order metadata (`agestyles_settlement`); later rate changes never touch it. USD
 * stays the accounting currency: the order total does not change.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type OrderRow = {
  id: string;
  total: number;
  currency_code: string;
  metadata?: Record<string, unknown> | null;
};
type OrderService = {
  retrieveOrder(id: string, config?: Record<string, unknown>): Promise<OrderRow>;
  updateOrders(id: string, data: { metadata: Record<string, unknown> }): Promise<unknown>;
};
const domain = () => import("@agestyles/domain/currency");
const orders = (scope: Scope) => scope.resolve(Modules.ORDER) as unknown as OrderService;

export async function orderWithMetadata(scope: Scope, orderId: string): Promise<OrderRow> {
  return orders(scope).retrieveOrder(orderId, {
    select: ["id", "total", "currency_code", "metadata"],
  });
}

export async function currentSettlement(
  scope: Scope,
  orderId: string,
): Promise<SettlementSnapshot | null> {
  const [rules, order] = await Promise.all([domain(), orderWithMetadata(scope, orderId)]);
  return rules.readSettlement(order.metadata);
}

/**
 * `cup` freezes (or keeps, while still valid) the amount; `usd` drops it. Neither is allowed
 * once a proof is pending or verified: the amount the buyer paid must stay the one agreed.
 */
export async function chooseSettlement(
  scope: Scope,
  orderId: string,
  sellerId: string,
  currency: "usd" | "cup",
  hasOpenProof: boolean,
): Promise<SettlementSnapshot | null> {
  const [rules, order] = await Promise.all([domain(), orderWithMetadata(scope, orderId)]);
  const existing = rules.readSettlement(order.metadata);
  if (hasOpenProof) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Ya hay un comprobante enviado: no se puede cambiar la moneda de pago.",
    );
  }
  if (currency === "usd") {
    if (!existing) return null;
    const rest = { ...(order.metadata ?? {}) };
    delete rest.agestyles_settlement;
    await orders(scope).updateOrders(orderId, { metadata: rest });
    return null;
  }
  if (existing && !rules.settlementExpired(existing)) return existing;
  if (order.currency_code !== "usd") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Este pedido no está en USD.");
  }
  const view = await readStoreCurrency(scope, sellerId);
  if (!view.effective) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Todavía no hay tasa para pagar en CUP. Paga en USD o inténtalo más tarde.",
    );
  }
  const snapshot = rules.buildSettlement(
    Number(order.total),
    view.effective,
    view.settings.rounding,
  );
  if (!snapshot) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "No se pudo calcular el importe en CUP.");
  }
  await orders(scope).updateOrders(orderId, {
    metadata: { ...(order.metadata ?? {}), agestyles_settlement: snapshot },
  });
  return snapshot;
}

/**
 * Whether a proof in CUP fits the frozen amount. The expiry does not reject: past the 24 hours
 * the store decides (it keeps the closed rate by default), so only the amount is compared.
 */
export async function assertCupProof(
  scope: Scope,
  orderId: string,
  paid: number,
): Promise<SettlementSnapshot> {
  const [rules, snapshot] = await Promise.all([domain(), currentSettlement(scope, orderId)]);
  if (!snapshot) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Elige primero pagar en CUP para fijar el importe.",
    );
  }
  if (!rules.proofMatches(paid, snapshot)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `El importe del comprobante no coincide con ${snapshot.amount} CUP (tolerancia ${rules.PROOF_TOLERANCE_PCT} %).`,
    );
  }
  return snapshot;
}
