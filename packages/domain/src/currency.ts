/**
 * Two currencies (AG-78). USD stays the accounting currency inside Medusa; CUP is a settlement
 * currency derived with a rate. The platform has one rate (elTOQUE or manual); a store may follow
 * it with an adjustment or fix its own inside a safety band. A rate used to charge is frozen in
 * the order, so a later change never moves what a buyer already agreed to pay.
 */
import type { CupExchangeRate } from "./exchange-rate.ts";

export type DisplayCurrency = "usd" | "cup";

/** Settings a store keeps (seller metadata `agestyles_currency`). */
export type SellerCurrencySettings = {
  /** Follow the platform rate (default). */
  follow_platform: boolean;
  /** Percentage added to the platform rate when following it (−25 … +25). */
  adjust_pct: number;
  /** Own fixed rate, used when `follow_platform` is false. */
  cup_per_usd: number | null;
  /** CUP amounts to charge are rounded to this step (1, 5, 10, 50, 100). */
  rounding: number;
  /** Fixed CUP price per unit of an offer (offer id → CUP); wins over `usd × rate`. */
  cup_prices?: Record<string, number>;
};

export const MAX_CUP_PRICE = 1_000_000;
export const MAX_CUP_PRICES = 500;

/** Keeps the valid entries of a stored map of fixed CUP prices. */
export function normalizeCupPrices(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_CUP_PRICES) break;
    if (finite(value) && value > 0 && value <= MAX_CUP_PRICE) out[id] = Math.round(value);
  }
  return out;
}

export const DEFAULT_SELLER_CURRENCY: SellerCurrencySettings = {
  follow_platform: true,
  adjust_pct: 0,
  cup_per_usd: null,
  rounding: 5,
};

/** Own rates and adjustments must stay within ±25 % of the platform rate. */
export const RATE_BAND_PCT = 25;
export const ROUNDING_STEPS = [1, 5, 10, 50, 100] as const;
/** How long a settlement amount stays valid, and the tolerance of a payment proof. */
export const SETTLEMENT_VALID_HOURS = 24;
export const PROOF_TOLERANCE_PCT = 1;

export type EffectiveRate = {
  rate: number;
  /** «platform» (as published), «platform_adjusted» or «store» (fixed by the store). */
  basis: "platform" | "platform_adjusted" | "store";
};

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Reads whatever is stored and returns valid settings (defaults for anything odd). */
export function normalizeSellerCurrency(raw: unknown): SellerCurrencySettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rounding = ROUNDING_STEPS.find((step) => step === value.rounding);
  const own = finite(value.cup_per_usd) && value.cup_per_usd > 0 ? value.cup_per_usd : null;
  const adjust = finite(value.adjust_pct)
    ? Math.min(RATE_BAND_PCT, Math.max(-RATE_BAND_PCT, Math.round(value.adjust_pct * 100) / 100))
    : 0;
  return {
    follow_platform: value.follow_platform === false && own !== null ? false : true,
    adjust_pct: adjust,
    cup_per_usd: own,
    rounding: rounding ?? DEFAULT_SELLER_CURRENCY.rounding,
    cup_prices: normalizeCupPrices(value.cup_prices),
  };
}

/** Whether a fixed rate is inside the band around the platform's. */
export function rateInBand(rate: number, platformRate: number): boolean {
  if (!(rate > 0) || !(platformRate > 0)) return false;
  const gap = (Math.abs(rate - platformRate) / platformRate) * 100;
  return gap <= RATE_BAND_PCT + 1e-9;
}

/**
 * Checks what a store wants to save. Returns the clean settings or a message in Spanish.
 * `allowOwnRate` is the administration's switch «Las tiendas pueden fijar su tasa».
 */
export function validateSellerCurrency(
  input: Partial<SellerCurrencySettings>,
  platformRate: number | null,
  allowOwnRate: boolean,
): { ok: true; settings: SellerCurrencySettings } | { ok: false; error: string } {
  const follow = input.follow_platform !== false;
  const rounding = ROUNDING_STEPS.find((step) => step === input.rounding);
  if (input.rounding !== undefined && !rounding) {
    return { ok: false, error: "El redondeo debe ser 1, 5, 10, 50 o 100 CUP." };
  }
  if (!(platformRate && platformRate > 0)) {
    return { ok: false, error: "La plataforma todavía no tiene una tasa. Inténtalo más tarde." };
  }
  if (follow) {
    const adjust = input.adjust_pct ?? 0;
    if (!finite(adjust) || Math.abs(adjust) > RATE_BAND_PCT) {
      return { ok: false, error: `El ajuste no puede pasar de ±${RATE_BAND_PCT} %.` };
    }
    return {
      ok: true,
      settings: {
        follow_platform: true,
        adjust_pct: Math.round(adjust * 100) / 100,
        cup_per_usd: null,
        rounding: rounding ?? DEFAULT_SELLER_CURRENCY.rounding,
      },
    };
  }
  if (!allowOwnRate) {
    return { ok: false, error: "La administración no permite fijar una tasa propia por ahora." };
  }
  const own = input.cup_per_usd;
  if (!finite(own) || own <= 0) return { ok: false, error: "Escribe una tasa válida." };
  if (!rateInBand(own, platformRate)) {
    const low = Math.round(platformRate * (1 - RATE_BAND_PCT / 100) * 100) / 100;
    const high = Math.round(platformRate * (1 + RATE_BAND_PCT / 100) * 100) / 100;
    return {
      ok: false,
      error: `La tasa debe estar entre ${low} y ${high} CUP por USD (±${RATE_BAND_PCT} % de la tasa de la plataforma).`,
    };
  }
  return {
    ok: true,
    settings: {
      follow_platform: false,
      adjust_pct: 0,
      cup_per_usd: Math.round(own * 100) / 100,
      rounding: rounding ?? DEFAULT_SELLER_CURRENCY.rounding,
    },
  };
}

/**
 * The rate a store uses today. A fixed rate that fell out of the band (the platform moved) is
 * not used: the store goes back to the platform's until it is updated.
 */
export function effectiveRate(
  platformRate: number | null | undefined,
  settings: SellerCurrencySettings | null | undefined,
  allowOwnRate = true,
): EffectiveRate | null {
  if (!(platformRate && platformRate > 0)) return null;
  const s = settings ?? DEFAULT_SELLER_CURRENCY;
  if (
    !s.follow_platform &&
    allowOwnRate &&
    s.cup_per_usd &&
    rateInBand(s.cup_per_usd, platformRate)
  ) {
    return { rate: s.cup_per_usd, basis: "store" };
  }
  if (s.follow_platform && s.adjust_pct !== 0) {
    return {
      rate: Math.round(platformRate * (1 + s.adjust_pct / 100) * 100) / 100,
      basis: "platform_adjusted",
    };
  }
  return { rate: platformRate, basis: "platform" };
}

/** CUP amount a buyer pays: rounded to the step. */
export function cupToCharge(usd: number, rate: number, rounding: number): number | null {
  if (!finite(usd) || usd < 0 || !(rate > 0)) return null;
  const step = rounding > 0 ? rounding : 1;
  return Math.round((usd * rate) / step) * step;
}

/**
 * The fixed CUP price of an offer belongs to its normal price. On a reduced one (AG-225) the rate
 * applies, unless the fixed price is still the cheaper: a sale never costs more than no sale.
 */
export function fixedCupFor(
  fixed: number | null | undefined,
  usd: number,
  rate: number | null | undefined,
  rounding: number,
  reduced: boolean,
): number | null {
  if (!fixed) return null;
  if (!reduced || !rate) return fixed;
  return fixed <= (cupToCharge(usd, rate, rounding) ?? Infinity) ? fixed : null;
}

/** What a card, a cart or a checkout shows: one main amount and the other in grey. */
export function priceLines(
  usd: number | null | undefined,
  currency: DisplayCurrency,
  rate: number | null | undefined,
  rounding = 1,
  /** A fixed CUP price set by the store for this offer: it replaces `usd × rate`. */
  fixedCup?: number | null,
): { primary: string; secondary: string | null } | null {
  if (usd == null || !finite(usd) || usd < 0) return null;
  const dollars = `${new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd)} USD`;
  const cup =
    fixedCup && fixedCup > 0
      ? fixedCup
      : rate && rate > 0
        ? cupToCharge(usd, rate, rounding)
        : null;
  const pesos =
    cup === null
      ? null
      : `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: true }).format(cup)} CUP`;
  if (currency === "cup" && pesos) return { primary: pesos, secondary: `≈ ${dollars}` };
  return { primary: dollars, secondary: pesos ? `≈ ${pesos}` : null };
}

/** Frozen in the order when a buyer chooses to pay in CUP (stored in order metadata). */
export type SettlementSnapshot = {
  currency: "cup";
  usd: number;
  rate: number;
  rounding: number;
  /** CUP the buyer has to pay. */
  amount: number;
  basis: EffectiveRate["basis"];
  /** Part of `amount` that comes from fixed CUP prices of offers (not from the rate). */
  fixed_cup?: number;
  locked_at: string;
  valid_until: string;
};

export function buildSettlement(
  usd: number,
  effective: EffectiveRate,
  rounding: number,
  now: Date = new Date(),
  /** Lines with a fixed CUP price: their USD value leaves the rate part, their CUP is added. */
  fixed?: { usd: number; cup: number } | null,
): SettlementSnapshot | null {
  if (!finite(usd) || usd < 0) return null;
  const rest = Math.max(0, usd - (fixed?.usd ?? 0));
  const converted = cupToCharge(rest, effective.rate, rounding);
  if (converted === null) return null;
  const amount = converted + (fixed?.cup ?? 0);
  return {
    ...(fixed && fixed.cup > 0 ? { fixed_cup: fixed.cup } : {}),
    currency: "cup",
    usd,
    rate: effective.rate,
    rounding,
    amount,
    basis: effective.basis,
    locked_at: now.toISOString(),
    valid_until: new Date(now.getTime() + SETTLEMENT_VALID_HOURS * 3600_000).toISOString(),
  };
}

/** Whether a proof's amount is close enough to the frozen one (1 % either way). */
export function proofMatches(paid: number, snapshot: Pick<SettlementSnapshot, "amount">): boolean {
  if (!finite(paid) || paid <= 0 || !(snapshot.amount > 0)) return false;
  return Math.abs(paid - snapshot.amount) / snapshot.amount <= PROOF_TOLERANCE_PCT / 100 + 1e-9;
}

export function settlementExpired(
  snapshot: Pick<SettlementSnapshot, "valid_until">,
  now = new Date(),
): boolean {
  const until = Date.parse(snapshot.valid_until);
  return Number.isFinite(until) && now.getTime() > until;
}

/** Convenience: the platform's published rate as a plain number. */
export const platformRateOf = (rate: CupExchangeRate | null | undefined): number | null =>
  rate && rate.rate > 0 ? rate.rate : null;

/** Reads the frozen CUP amount out of an order's metadata; anything malformed counts as none. */
export function readSettlement(metadata: unknown): SettlementSnapshot | null {
  const raw =
    metadata && typeof metadata === "object"
      ? (metadata as Record<string, unknown>).agestyles_settlement
      : null;
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (
    s.currency !== "cup" ||
    !finite(s.usd as number) ||
    !(Number(s.rate) > 0) ||
    !(Number(s.amount) > 0) ||
    typeof s.valid_until !== "string" ||
    typeof s.locked_at !== "string"
  ) {
    return null;
  }
  return s as unknown as SettlementSnapshot;
}
