import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ApplicationMethodType,
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  PromotionActions,
  PromotionStatus,
  PromotionType,
  RuleType,
} from "@medusajs/framework/utils";
import {
  batchPromotionRulesWorkflow,
  deletePromotionsWorkflow,
  updatePromotionsWorkflow,
} from "@medusajs/medusa/core-flows";
import {
  createSellerPromotionsWorkflow,
  updateCartSellerPromotionsWorkflow,
  updateSellersWorkflow,
} from "@mercurjs/core/workflows";
import {
  editedCoupon,
  offersInScope,
  parseCouponScope,
  type CouponScope,
  type ScopedOffer,
} from "./coupon-scope-rules";
import type { CouponInput, CouponCheck } from "@agestyles/domain/coupons" with {
  "resolution-mode": "import",
};

/**
 * AG-80: coupons of one store (Mercur 2.4.1 seller promotions + Medusa cart promotions).
 *
 * The discount itself is a Medusa promotion linked to the store, so Medusa prices the cart,
 * the payment and the order with it. What Medusa cannot express lives in the seller's metadata
 * (`agestyles_coupons`): minimum purchase, dates and uses per buyer, checked when the buyer
 * applies the code. A coupon only discounts the store's own products: its target rule lists the
 * store's offers, and is refreshed before every use so new products count too. Codes are unique
 * platform-wide in Medusa, so the stored code is prefixed with the store; the buyer types only
 * the plain code and the server finds the store it belongs to in the cart.
 */
const KEY = "agestyles_coupons";
const OFFER_ATTRIBUTE = "items.metadata.offer_id";

type Rules = {
  parseCouponInput(body: unknown): CouponInput;
  normalizeCouponCode(raw: unknown): string;
  storedCouponCode(storeKey: string, code: string): string;
  checkCoupon(
    coupon: Pick<CouponInput, "min_subtotal" | "starts_at" | "ends_at" | "max_uses" | "per_buyer">,
    context: { now: Date; subtotal: number; total_uses: number; buyer_uses: number },
  ): CouponCheck;
  couponLabel(coupon: Pick<CouponInput, "kind" | "value">): string;
  CouponError: new (message?: string) => Error;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/coupons") as unknown as Promise<Rules>);

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: { take?: number; skip?: number; order?: Record<string, "ASC" | "DESC"> };
  }): Promise<{ data: Row[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

export type CouponRecord = CouponInput &
  CouponScope & {
    promotion_id: string;
    active: boolean;
    /** Kept for its orders, out of the list of the ones in use (AG-250). */
    archived?: boolean;
  };

const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);

async function guard<T>(fn: () => T | Promise<T>): Promise<T> {
  const { CouponError } = await loadRules();
  try {
    return await fn();
  } catch (error) {
    if (error instanceof CouponError) throw invalid(error.message);
    throw error;
  }
}

async function findSeller(scope: Scope, sellerId: string): Promise<Row> {
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "metadata"],
    filters: { id: sellerId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  return data[0];
}

const recordsOf = (seller: Row): CouponRecord[] => {
  const stored = seller.metadata?.[KEY];
  return Array.isArray(stored) ? (stored as CouponRecord[]) : [];
};

async function saveRecords(scope: Scope, seller: Row, records: CouponRecord[]) {
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: seller.id },
      update: { metadata: { ...(seller.metadata ?? {}), [KEY]: records } },
    },
  });
}

/** The short key that prefixes this store's codes inside Medusa. */
export const storeKey = (sellerId: string) => sellerId.replace(/^sel_/i, "").slice(-10);

/** The store's offers a coupon discounts: all of them, or those of its products and categories. */
async function sellerOfferIds(
  scope: Scope,
  sellerId: string,
  limits: CouponScope = {},
): Promise<string[]> {
  const { data } = await graphOf(scope).graph({
    entity: "offer",
    fields: limits.category_ids?.length
      ? ["id", "product_id", "product.categories.id", "product.categories.mpath"]
      : ["id", "product_id"],
    filters: { seller_id: sellerId },
    pagination: { take: 5000 },
  });
  return offersInScope(data as ScopedOffer[], limits);
}

/**
 * Orders made with each stored code, cancelled ones included. Medusa only counts the uses of the
 * promotions that have a limit, so the others always said 0.
 */
async function ordersWith(scope: Scope, codes: string[]): Promise<Map<string, number>> {
  if (!codes.length) return new Map();
  const database = scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as {
    raw(sql: string, bindings: object): Promise<{ rows: { code: string; orders: number }[] }>;
  };
  const { rows } = await database.raw(
    `select a.code, count(distinct i.order_id)::int as orders
     from order_line_item_adjustment a
     join order_item i on i.item_id = a.item_id and i.deleted_at is null
     where a.deleted_at is null and a.code = any(:codes)
     group by a.code`,
    { codes },
  );
  return new Map(rows.map(({ code, orders }) => [code, Number(orders)]));
}

/** One change at a time per store: they all live in the same record. */
const couponLock = <T>(scope: Scope, sellerId: string, job: () => Promise<T>) =>
  scope
    .resolve(Modules.LOCKING)
    .execute(`agestyles-coupons:${sellerId}`, job, { timeout: 15 }) as Promise<T>;

export async function listCoupons(scope: Scope, sellerId: string) {
  const seller = await findSeller(scope, sellerId);
  const records = recordsOf(seller);
  const { storedCouponCode } = await loadRules();
  const codeOf = (record: CouponRecord) => storedCouponCode(storeKey(sellerId), record.code);
  const used = new Map<string, number>();
  const orders = await ordersWith(scope, records.map(codeOf));
  if (records.length) {
    const { data } = await graphOf(scope).graph({
      entity: "promotion",
      fields: ["id", "used"],
      filters: { id: records.map((record) => record.promotion_id) },
    });
    for (const row of data) used.set(row.id as string, Number(row.used ?? 0));
  }
  return records.map((record) => ({
    ...record,
    used: Math.max(used.get(record.promotion_id) ?? 0, orders.get(codeOf(record)) ?? 0),
  }));
}

export const createCoupon = (scope: Scope, sellerId: string, body: unknown) =>
  couponLock(scope, sellerId, () => create(scope, sellerId, body));

async function create(scope: Scope, sellerId: string, body: unknown) {
  const { parseCouponInput, storedCouponCode } = await loadRules();
  const input = await guard(() => parseCouponInput(body));
  const seller = await findSeller(scope, sellerId);
  const records = recordsOf(seller);
  const same = records.find((record) => record.code === input.code);
  if (same) {
    throw invalid(
      same.archived
        ? "Ya tienes un cupón archivado con ese código."
        : "Ya tienes un cupón con ese código.",
    );
  }
  const limits = parseCouponScope(body);
  const offers = await sellerOfferIds(scope, sellerId, limits);
  if (!offers.length)
    throw invalid(
      limits.product_ids || limits.category_ids
        ? "Ninguno de tus productos a la venta entra en ese cupón."
        : "Publica al menos un producto antes de crear un cupón.",
    );

  const { result } = await createSellerPromotionsWorkflow(scope as MedusaContainer).run({
    input: {
      seller_id: sellerId,
      promotions: [
        {
          code: storedCouponCode(storeKey(sellerId), input.code),
          type: PromotionType.STANDARD,
          status: PromotionStatus.ACTIVE,
          is_automatic: false,
          limit: input.max_uses,
          application_method: {
            type:
              input.kind === "percent"
                ? ApplicationMethodType.PERCENTAGE
                : ApplicationMethodType.FIXED,
            target_type: "items",
            allocation: "across",
            value: input.value,
            ...(input.kind === "fixed" ? { currency_code: "usd" } : {}),
            target_rules: [{ attribute: OFFER_ATTRIBUTE, operator: "in", values: offers }],
          },
        },
      ],
    } as never,
  });
  const promotionId = (result as Row[])[0]!.id as string;
  await saveRecords(scope, seller, [
    ...records,
    { ...input, ...limits, promotion_id: promotionId, active: true },
  ]);
  return listCoupons(scope, sellerId);
}

async function findRecord(scope: Scope, sellerId: string, code: unknown) {
  const { normalizeCouponCode } = await loadRules();
  const plain = await guard(() => normalizeCouponCode(code));
  const seller = await findSeller(scope, sellerId);
  const records = recordsOf(seller);
  const record = records.find((entry) => entry.code === plain);
  if (!record) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cupón no encontrado.");
  return { seller, records, record };
}

/** Pauses, resumes, archives or takes out of the archive; an archived one never discounts. */
export const setCouponState = (
  scope: Scope,
  sellerId: string,
  code: unknown,
  state: { active: boolean; archived?: boolean },
) =>
  couponLock(scope, sellerId, async () => {
    const { seller, records, record } = await findRecord(scope, sellerId, code);
    const { archived: was, ...rest } = record;
    const archived = state.archived ?? was;
    const active = state.active && !archived;
    await updatePromotionsWorkflow(scope as MedusaContainer).run({
      input: {
        promotionsData: [
          {
            id: record.promotion_id,
            status: active ? PromotionStatus.ACTIVE : PromotionStatus.INACTIVE,
          },
        ],
      } as never,
    });
    const next = { ...rest, active, ...(archived ? { archived: true } : {}) };
    await saveRecords(
      scope,
      seller,
      records.map((entry) => (entry === record ? next : entry)),
    );
    return listCoupons(scope, sellerId);
  });

/** Its code and kind stay; orders already made keep the discount they had (AG-250). */
export const editCoupon = (scope: Scope, sellerId: string, body: Record<string, unknown>) =>
  couponLock(scope, sellerId, async () => {
    const { parseCouponInput } = await loadRules();
    const { seller, records, record } = await findRecord(scope, sellerId, body.code);
    const input = await guard(() => parseCouponInput(editedCoupon(record, body)));
    const limits =
      "product_ids" in body || "category_ids" in body ? parseCouponScope(body) : record;
    const offers = await sellerOfferIds(scope, sellerId, limits);
    if (!offers.length) throw invalid("Ninguno de tus productos a la venta entra en ese cupón.");
    const used = (await listCoupons(scope, sellerId)).find(
      ({ code }) => code === record.code,
    )!.used;
    if (input.max_uses !== null && input.max_uses < used)
      throw invalid(`Ya se ha usado ${used} veces: el máximo no puede ser menor.`);
    await updatePromotionsWorkflow(scope as MedusaContainer).run({
      input: {
        promotionsData: [
          {
            id: record.promotion_id,
            limit: input.max_uses,
            // Medusa starts counting when there is a limit: the uses before it count too.
            ...(input.max_uses === null ? {} : { used }),
            application_method: { value: input.value },
          },
        ],
      } as never,
    });
    const { product_ids: _products, category_ids: _categories, ...rest } = record;
    await saveRecords(
      scope,
      seller,
      records.map((entry) =>
        entry === record
          ? {
              ...rest,
              ...input,
              ...(limits.product_ids ? { product_ids: limits.product_ids } : {}),
              ...(limits.category_ids ? { category_ids: limits.category_ids } : {}),
            }
          : entry,
      ),
    );
    return listCoupons(scope, sellerId);
  });

/** Only one that no order used; any other is archived, because its orders name it. */
export const deleteCoupon = (scope: Scope, sellerId: string, code: unknown) =>
  couponLock(scope, sellerId, async () => {
    const { seller, records, record } = await findRecord(scope, sellerId, code);
    const listed = await listCoupons(scope, sellerId);
    if (listed.find((entry) => entry.code === record.code)?.used)
      throw invalid("Este cupón ya se usó en algún pedido. Archívalo.");
    // The record first: without it the code stops working even if the rest fails.
    await saveRecords(
      scope,
      seller,
      records.filter((entry) => entry !== record),
    );
    await deletePromotionsWorkflow(scope as MedusaContainer).run({
      input: { ids: [record.promotion_id] },
    });
    return listCoupons(scope, sellerId);
  });

/** Keeps the promotion's product rule equal to the store's current offers. */
async function syncScope(scope: Scope, promotionId: string, offers: string[]) {
  const { data } = await graphOf(scope).graph({
    entity: "promotion",
    fields: [
      "id",
      "application_method.target_rules.id",
      "application_method.target_rules.attribute",
      "application_method.target_rules.values.value",
    ],
    filters: { id: promotionId },
  });
  const rule = (data[0]?.application_method?.target_rules as Row[] | undefined)?.find(
    (entry) => entry.attribute === OFFER_ATTRIBUTE,
  );
  if (!rule || !offers.length) throw invalid("El cupón no tiene productos disponibles.");
  const current = new Set((rule.values as Row[]).map((value) => value.value as string));
  if (current.size === offers.length && offers.every((id) => current.has(id))) return;
  await batchPromotionRulesWorkflow(scope as MedusaContainer).run({
    input: {
      id: promotionId,
      rule_type: RuleType.TARGET_RULES,
      update: [{ id: rule.id, values: offers }],
    } as never,
  });
}

type CouponCart = {
  customer_id?: string | null;
  customer?: { id?: string } | null;
  email?: string | null;
  completed_at?: unknown;
  promotions?: { id?: string; code?: string | null; is_automatic?: boolean | null }[];
  items?: {
    quantity: number;
    unit_price: number;
    offer?: { id?: string; seller_id?: string } | null;
    adjustments?: { code?: string | null; promotion_id?: string | null }[];
  }[];
};

async function readCart(scope: Scope, cartId: string, actorId: string | null) {
  const { data } = await graphOf(scope).graph({
    entity: "cart",
    fields: [
      "id",
      "completed_at",
      "customer_id",
      "customer.has_account",
      "email",
      "items.quantity",
      "items.unit_price",
      "items.offer.id",
      "items.offer.seller_id",
      "promotions.id",
      "promotions.code",
      "promotions.is_automatic",
    ],
    filters: { id: cartId },
  });
  const cart = data[0];
  // Preserve Medusa’s capability-by-cart-ID model for guest carts, including guest email profiles.
  // A missing customer relation is not proof that an attached account is a guest.
  if (
    !cart ||
    (cart.customer_id && cart.customer_id !== actorId && cart.customer?.has_account !== false)
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cart not found.");
  }
  if (cart.completed_at) throw invalid("El carrito ya tiene un pedido.");
  return cart as CouponCart;
}

async function buyerUses(
  scope: Scope,
  cart: CouponCart,
  stored: string,
  limit: number,
): Promise<number> {
  const customerId = cart.customer_id ?? cart.customer?.id;
  const filters = customerId
    ? { customer_id: customerId }
    : cart.email
      ? { email: cart.email }
      : null;
  if (!filters) return 0;
  let uses = 0;
  const take = 100;
  for (let skip = 0; ; skip += take) {
    const { data } = await graphOf(scope).graph({
      entity: "order",
      fields: ["id", "status", "items.adjustments.code"],
      filters,
      pagination: { take, skip, order: { id: "ASC" } },
    });
    uses += data.filter(
      (order) =>
        order.status !== "canceled" &&
        ((order.items as Row[]) ?? []).some((item) =>
          ((item.adjustments as Row[]) ?? []).some((adjustment) => adjustment.code === stored),
        ),
    ).length;
    if (uses >= limit || data.length < take) return uses;
  }
}

async function couponProblem(
  scope: Scope,
  cart: CouponCart,
  sellerId: string,
  record: CouponRecord,
  stored: string,
) {
  const { checkCoupon } = await loadRules();
  const subtotal = (cart.items ?? [])
    .filter((line) => line.offer?.seller_id === sellerId)
    .reduce((sum, line) => sum + Number(line.unit_price) * Number(line.quantity), 0);
  const {
    data: [promotion],
  } = await graphOf(scope).graph({
    entity: "promotion",
    fields: ["id", "used", "status", "code"],
    filters: { id: record.promotion_id },
  });
  if (
    !Number.isFinite(subtotal) ||
    !promotion ||
    promotion.code !== stored ||
    promotion.status !== PromotionStatus.ACTIVE
  ) {
    return "El cupón ya no está disponible.";
  }
  const verdict = checkCoupon(record, {
    now: new Date(),
    subtotal: Math.round(subtotal * 100) / 100,
    total_uses: Number(promotion.used ?? 0),
    buyer_uses: await buyerUses(scope, cart, stored, record.per_buyer),
  });
  return verdict.ok ? null : verdict.message;
}

/**
 * Applies the code the buyer typed to the cart: finds which store of the cart owns it, checks
 * its rules and lets Medusa discount that store's products.
 */
export async function applyCoupon(
  scope: Scope,
  input: { cart_id: unknown; code: unknown },
  actorId: string | null,
) {
  const { normalizeCouponCode, storedCouponCode, couponLabel } = await loadRules();
  if (typeof input.cart_id !== "string" || !input.cart_id) throw invalid("Falta el carrito.");
  const cart = await readCart(scope, input.cart_id, actorId);
  const code = await guard(() => normalizeCouponCode(input.code));

  const sellers = new Set((cart.items ?? []).map((line) => line.offer?.seller_id));
  for (const sellerId of sellers) {
    if (!sellerId) continue;
    // A store whose plan no longer has coupons keeps them saved, but they stop applying.
    const seller = await findSeller(scope, sellerId);
    if (!(await sellerHasModule(scope, seller, "coupons"))) continue;
    const record = recordsOf(seller).find((entry) => entry.code === code && entry.active);
    if (!record) continue;

    const stored = storedCouponCode(storeKey(sellerId), code);
    const problem = await couponProblem(scope, cart, sellerId, record, stored);
    if (problem) throw invalid(problem);
    const offers = await sellerOfferIds(scope, sellerId, record);
    const limited = record.product_ids || record.category_ids;
    if (limited && !(cart.items ?? []).some(({ offer }) => offer?.id && offers.includes(offer.id)))
      throw invalid("Ese cupón solo vale para algunos productos, y ninguno está en tu carrito.");
    await syncScope(scope, record.promotion_id, offers);
    await updateCartSellerPromotionsWorkflow(scope as MedusaContainer).run({
      input: {
        cart_id: input.cart_id,
        promo_codes: [stored],
        action: PromotionActions.ADD,
        force_refresh_payment_collection: true,
      },
    });
    return { applied: { code, label: couponLabel(record) } };
  }
  throw invalid("Ese cupón no existe o no es de ninguna tienda de tu carrito.");
}

/** The cart route has promotion codes. Mercur 2.4.1 passes IDs and line adjustments to its
 * validate hook. Check both so a linked coupon without a current adjustment is still reviewed. */
export async function brokenCoupons(scope: Scope, cart: CouponCart) {
  const broken: { stored: string; code: string; message: string }[] = [];
  if (cart.completed_at) return broken;
  const coupons = new Map<string, string>();
  for (const line of cart.items ?? []) {
    for (const { code, promotion_id } of line.adjustments ?? []) {
      if (!code?.includes("~")) continue;
      const sellerId = line.offer?.seller_id;
      if (!sellerId || !promotion_id || !code.startsWith(storeKey(sellerId) + "~")) {
        throw invalid("El cupón no corresponde a esta tienda. Quítalo del carrito para continuar.");
      }
      coupons.set(promotion_id, code);
    }
  }
  const missing: string[] = [];
  for (const { id, code, is_automatic } of cart.promotions ?? []) {
    if (!id || is_automatic || coupons.has(id)) continue;
    if (!code) missing.push(id);
    else if (code.includes("~")) coupons.set(id, code);
  }
  if (missing.length) {
    const { data } = await graphOf(scope).graph({
      entity: "promotion",
      fields: ["id", "code", "is_automatic"],
      filters: { id: missing },
    });
    for (const { id, code, is_automatic } of data) {
      if (!is_automatic && code?.includes("~")) coupons.set(id, code);
    }
  }
  const sellers = new Set((cart.items ?? []).map((line) => line.offer?.seller_id));
  for (const [id, stored] of coupons) {
    const [key, code] = stored.split("~");
    const sellerId = [...sellers].find((seller) => seller && storeKey(seller) === key);
    const seller = sellerId && (await findSeller(scope, sellerId));
    const record =
      seller && recordsOf(seller).find((entry) => entry.promotion_id === id && entry.code === code);
    if (!sellerId || !seller || !record || !(await sellerHasModule(scope, seller, "coupons"))) {
      broken.push({ stored, code, message: "El cupón ya no está disponible." });
    } else if (!record.active) {
      broken.push({ stored, code, message: "La tienda ha pausado este cupón." });
    } else {
      const message = await couponProblem(scope, cart, sellerId, record, stored);
      if (message) broken.push({ stored, code, message });
    }
  }
  return broken;
}

/** Mercur holds the cart lock. A retry of a completed order must still return its order group. */
export async function validateCheckoutCoupons(scope: Scope, cart: CouponCart) {
  const [broken] = await brokenCoupons(scope, cart);
  if (broken) {
    throw invalid(
      `El cupón ${broken.code} ya no se puede usar en esta compra. ${broken.message} Quítalo del carrito para continuar.`,
    );
  }
}

/** Takes off the cart the coupons that no longer apply and says why. */
export async function recheckCoupons(scope: Scope, cartId: unknown, actorId: string | null) {
  if (typeof cartId !== "string" || !cartId) throw invalid("Falta el carrito.");
  const cart = await readCart(scope, cartId, actorId);
  const broken = await brokenCoupons(scope, cart);
  if (broken.length)
    await updateCartSellerPromotionsWorkflow(scope as MedusaContainer).run({
      input: {
        cart_id: cartId,
        promo_codes: broken.map(({ stored }) => stored),
        action: PromotionActions.REMOVE,
        force_refresh_payment_collection: true,
      },
    });
  return { removed: broken.map(({ code, message }) => ({ code, message })) };
}

/** Takes every coupon off the cart. */
export async function removeCoupons(scope: Scope, cartId: unknown, actorId: string | null) {
  if (typeof cartId !== "string" || !cartId) throw invalid("Falta el carrito.");
  const cart = await readCart(scope, cartId, actorId);
  const codes = (cart.promotions ?? []).flatMap(({ code, is_automatic }) =>
    !is_automatic && code?.includes("~") ? [code] : [],
  );
  if (!codes.length) return { applied: null };
  await updateCartSellerPromotionsWorkflow(scope as MedusaContainer).run({
    input: {
      cart_id: cartId,
      promo_codes: codes,
      action: PromotionActions.REMOVE,
      force_refresh_payment_collection: true,
    },
  });
  return { applied: null };
}

/** Whether a seller's plan includes a module (AG-82), from the base store's plan list. */
async function sellerHasModule(scope: Scope, seller: Row, module: "coupons"): Promise<boolean> {
  const { accessFromMetadata, hasModule } = await import("@agestyles/domain/plans");
  const { data } = await graphOf(scope).graph({ entity: "store", fields: ["id", "metadata"] });
  const access = accessFromMetadata(
    data[0]?.metadata?.agestyles_plans,
    seller.metadata?.agestyles_plan,
  );
  return hasModule(access, module);
}
