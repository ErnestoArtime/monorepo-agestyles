/**
 * AG-80: coupons of one store. Pure rules shared by the API (which validates and applies them)
 * and the apps (which show them), so «válido hasta», «mínimo» and «un uso por comprador» mean the
 * same on both sides. A coupon only ever discounts the products of the store that created it.
 */

export class CouponError extends Error {}

export const COUPON_KINDS = ["percent", "fixed"] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

/** What the form suggests for a percentage coupon. */
export const DEFAULT_PERCENT = 5;
export const MAX_PERCENT = 90;

export type CouponInput = {
  code: string;
  kind: CouponKind;
  /** Percent (1-90) or an amount in USD, the accounting currency. */
  value: number;
  /** Minimum of the store's products in the cart, in USD. */
  min_subtotal: number | null;
  starts_at: string | null;
  ends_at: string | null;
  /** Total uses allowed across all buyers. */
  max_uses: number | null;
  /** Uses allowed per buyer. One by default; the store may allow more. */
  per_buyer: number;
};

/** «bienvenida 10» → «BIENVENIDA10»: upper case, no accents, spaces or odd symbols. */
export function normalizeCouponCode(raw: unknown): string {
  const code = String(raw ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) {
    throw new CouponError("El código debe tener de 3 a 20 letras, números, guion o guion bajo.");
  }
  return code;
}

function optionalNumber(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(String(value).replace(",", "."));
  if (!Number.isFinite(number) || number < 0) throw new CouponError(`${label} no es válido.`);
  return number;
}

/** Minutes La Habana is ahead of UTC on a given moment (negative: -300, or -240 in summer). */
function havanaOffset(at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Havana",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const local = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((local - at.getTime()) / 60_000);
}

/** A day typed without time is a whole day in La Habana: until its last second, or from its first. */
function optionalDate(value: unknown, label: string, end = false): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) {
    const wall = new Date(`${String(value).trim()}T${end ? "23:59:59" : "00:00:00"}.000Z`);
    if (Number.isNaN(wall.getTime())) throw new CouponError(`${label} no es una fecha válida.`);
    return new Date(wall.getTime() - havanaOffset(wall) * 60_000).toISOString();
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new CouponError(`${label} no es una fecha válida.`);
  return date.toISOString();
}

/** Reads and checks what the store typed. Throws `CouponError` with a message to show as is. */
export function parseCouponInput(body: unknown): CouponInput {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const code = normalizeCouponCode(raw.code);
  const kind = raw.kind as CouponKind;
  if (!COUPON_KINDS.includes(kind)) throw new CouponError("Elige si el descuento es % o monto.");
  const value = optionalNumber(raw.value, "El descuento");
  if (value === null || value <= 0) throw new CouponError("Indica cuánto descuenta el cupón.");
  if (kind === "percent" && (!Number.isInteger(value) || value > MAX_PERCENT)) {
    throw new CouponError(`El porcentaje debe ser un número entero de 1 a ${MAX_PERCENT}.`);
  }
  const maxUses = optionalNumber(raw.max_uses, "El máximo de usos");
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
    throw new CouponError("El máximo de usos debe ser un entero de 1 o más.");
  }
  const perBuyer = optionalNumber(raw.per_buyer, "Los usos por comprador") ?? 1;
  if (!Number.isInteger(perBuyer) || perBuyer < 1 || perBuyer > 100) {
    throw new CouponError("Los usos por comprador deben ser un entero de 1 a 100.");
  }
  const startsAt = optionalDate(raw.starts_at, "La fecha de inicio");
  const endsAt = optionalDate(raw.ends_at, "La fecha de fin", true);
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new CouponError("La fecha de fin debe ser posterior a la de inicio.");
  }
  return {
    code,
    kind,
    value,
    min_subtotal: optionalNumber(raw.min_subtotal, "La compra mínima"),
    starts_at: startsAt,
    ends_at: endsAt,
    max_uses: maxUses,
    per_buyer: perBuyer,
  };
}

/** What Medusa stores as the promotion code: the buyer types `code`, never this. Codes are unique
 * across the whole platform in Medusa, so each one is prefixed with its store. */
export function storedCouponCode(storeKey: string, code: string): string {
  return `${storeKey}~${code}`;
}

export type CouponCheck = { ok: true } | { ok: false; reason: CouponReason; message: string };
export type CouponReason = "not_started" | "expired" | "min_subtotal" | "exhausted" | "buyer_limit";

/** Whether a coupon can be used now by this buyer, with the message to show when it cannot. */
export function checkCoupon(
  coupon: Pick<CouponInput, "min_subtotal" | "starts_at" | "ends_at" | "max_uses" | "per_buyer">,
  context: {
    now: Date;
    /** USD of this store's products in the cart. */
    subtotal: number;
    /** Times the coupon was already used, by anybody. */
    total_uses: number;
    /** Times this buyer already used it. */
    buyer_uses: number;
  },
): CouponCheck {
  const now = context.now.toISOString();
  if (coupon.starts_at && now < coupon.starts_at) {
    return { ok: false, reason: "not_started", message: "Este cupón todavía no está activo." };
  }
  if (coupon.ends_at && now > coupon.ends_at) {
    return { ok: false, reason: "expired", message: "Este cupón ya venció." };
  }
  if (coupon.max_uses !== null && context.total_uses >= coupon.max_uses) {
    return { ok: false, reason: "exhausted", message: "Este cupón ya se agotó." };
  }
  if (context.buyer_uses >= coupon.per_buyer) {
    return { ok: false, reason: "buyer_limit", message: "Ya usaste este cupón." };
  }
  if (coupon.min_subtotal !== null && context.subtotal < coupon.min_subtotal) {
    return {
      ok: false,
      reason: "min_subtotal",
      message: `Este cupón pide una compra mínima de ${coupon.min_subtotal} USD en esa tienda.`,
    };
  }
  return { ok: true };
}

/** «5 % de descuento» or «3 USD de descuento». */
export function couponLabel(coupon: Pick<CouponInput, "kind" | "value">): string {
  const value = coupon.value.toLocaleString("es-ES", { maximumFractionDigits: 2 });
  return coupon.kind === "percent" ? `${value} % de descuento` : `${value} USD de descuento`;
}
