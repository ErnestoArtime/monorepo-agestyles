import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { updateStoresWorkflow } from "@medusajs/medusa/core-flows";
import type { EffectiveRate, SellerCurrencySettings } from "@agestyles/domain/currency" with { "resolution-mode": "import" };
import { readExchangeRate } from "./exchange-rate";

/**
 * AG-78: two currencies. The platform rate is the one of AG-54; a store may follow it with an
 * adjustment or fix its own inside a safety band, if the administration allows it. Everything
 * lives in metadata (seller `agestyles_currency`, base store `agestyles_currency_admin`).
 */
const SELLER_KEY = "agestyles_currency";
const ADMIN_KEY = "agestyles_currency_admin";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, unknown> & { id: string; metadata?: Record<string, unknown> | null };
type Graph = {
  graph(input: { entity: string; fields: string[]; filters?: Record<string, unknown> }): Promise<{ data: unknown[] }>;
};
const graph = (scope: Scope) => scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
const domain = () => import("@agestyles/domain/currency");

async function baseStore(scope: Scope): Promise<Row> {
  const { data } = await graph(scope).graph({ entity: "store", fields: ["id", "metadata"] });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Base store not found.");
  return data[0] as Row;
}

async function sellerRows(scope: Scope, ids?: string[]): Promise<Row[]> {
  const { data } = await graph(scope).graph({
    entity: "seller",
    fields: ["id", "metadata"],
    ...(ids ? { filters: { id: ids } } : {}),
  });
  return data as Row[];
}

export type CurrencyAdminSettings = { allow_store_rates: boolean };

export async function readCurrencyAdmin(scope: Scope): Promise<CurrencyAdminSettings> {
  const stored = (await baseStore(scope)).metadata?.[ADMIN_KEY] as Partial<CurrencyAdminSettings> | undefined;
  return { allow_store_rates: stored?.allow_store_rates !== false };
}

export async function writeCurrencyAdmin(scope: Scope, body: unknown): Promise<CurrencyAdminSettings> {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (typeof input.allow_store_rates !== "boolean") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Indica si las tiendas pueden fijar su tasa.");
  }
  const store = await baseStore(scope);
  const settings = { allow_store_rates: input.allow_store_rates };
  await updateStoresWorkflow(scope as MedusaContainer).run({
    input: { selector: { id: store.id }, update: { metadata: { ...(store.metadata ?? {}), [ADMIN_KEY]: settings } } },
  });
  return settings;
}

const platformRate = async (scope: Scope) => (await readExchangeRate(scope as MedusaContainer))?.rate ?? null;

export type StoreCurrencyView = {
  platform_rate: number | null;
  allow_store_rates: boolean;
  settings: SellerCurrencySettings;
  effective: EffectiveRate | null;
  band_pct: number;
};

export async function readStoreCurrency(scope: Scope, sellerId: string): Promise<StoreCurrencyView> {
  const [rules, admin, rate, [seller]] = await Promise.all([
    domain(),
    readCurrencyAdmin(scope),
    platformRate(scope),
    sellerRows(scope, [sellerId]),
  ]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  const settings = rules.normalizeSellerCurrency(seller.metadata?.[SELLER_KEY]);
  return {
    platform_rate: rate,
    allow_store_rates: admin.allow_store_rates,
    settings,
    effective: rules.effectiveRate(rate, settings, admin.allow_store_rates),
    band_pct: rules.RATE_BAND_PCT,
  };
}

export async function writeStoreCurrency(scope: Scope, sellerId: string, body: unknown): Promise<StoreCurrencyView> {
  const [rules, admin, rate, [seller]] = await Promise.all([
    domain(),
    readCurrencyAdmin(scope),
    platformRate(scope),
    sellerRows(scope, [sellerId]),
  ]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  const checked = rules.validateSellerCurrency(
    (body && typeof body === "object" ? body : {}) as Partial<SellerCurrencySettings>,
    rate,
    admin.allow_store_rates,
  );
  if (!checked.ok) throw new MedusaError(MedusaError.Types.INVALID_DATA, checked.error);
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: { metadata: { ...(seller.metadata ?? {}), [SELLER_KEY]: checked.settings } },
    },
  });
  return readStoreCurrency(scope, sellerId);
}

export type PublicCurrencyRates = {
  platform: { rate: number; source: string; updated_at: string; source_updated_at: string | null } | null;
  /** Only stores whose rate or rounding differs from the platform's defaults. */
  stores: Record<string, { rate: number; basis: EffectiveRate["basis"]; rounding: number }>;
};

/** What the buyer apps need to show prices in CUP: the platform rate and each store's own. */
export async function publicCurrencyRates(scope: Scope): Promise<PublicCurrencyRates> {
  const [rules, admin, exchange, sellers] = await Promise.all([
    domain(),
    readCurrencyAdmin(scope),
    readExchangeRate(scope as MedusaContainer),
    sellerRows(scope),
  ]);
  const stores: PublicCurrencyRates["stores"] = {};
  if (exchange) {
    for (const seller of sellers) {
      if (!seller.metadata?.[SELLER_KEY]) continue;
      const settings = rules.normalizeSellerCurrency(seller.metadata[SELLER_KEY]);
      const effective = rules.effectiveRate(exchange.rate, settings, admin.allow_store_rates);
      if (!effective) continue;
      if (effective.basis === "platform" && settings.rounding === rules.DEFAULT_SELLER_CURRENCY.rounding) continue;
      stores[seller.id] = { rate: effective.rate, basis: effective.basis, rounding: settings.rounding };
    }
  }
  return {
    platform: exchange
      ? { rate: exchange.rate, source: exchange.source, updated_at: exchange.updated_at, source_updated_at: exchange.source_updated_at }
      : null,
    stores,
  };
}
