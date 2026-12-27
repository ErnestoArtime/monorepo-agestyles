import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ApplicationMethodType,
  ContainerRegistrationKeys,
  MedusaError,
  PromotionActions,
  PromotionStatus,
  PromotionType,
  RuleType,
} from "@medusajs/framework/utils";
import { batchPromotionRulesWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows";
import {
  createSellerPromotionsWorkflow,
  updateCartSellerPromotionsWorkflow,
  updateSellersWorkflow,
} from "@mercurjs/core/workflows";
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
    pagination?: { take?: number };
  }): Promise<{ data: Row[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

export type CouponRecord = CouponInput & {
  promotion_id: string;
  active: boolean;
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

async function sellerOfferIds(scope: Scope, sellerId: string): Promise<string[]> {
  const { data } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["id"],
    filters: { seller_id: sellerId },
    pagination: { take: 5000 },
  });
  return data.map((offer) => offer.id as string);
}

export async function listCoupons(scope: Scope, sellerId: string) {
  const seller = await findSeller(scope, sellerId);
  const records = recordsOf(seller);
  const used = new Map<string, number>();
  if (records.length) {
    const { data } = await graphOf(scope).graph({
      entity: "promotion",
      fields: ["id", "used"],
      filters: { id: records.map((record) => record.promotion_id) },
    });
    for (const row of data) used.set(row.id as string, Number(row.used ?? 0));
  }
  return records.map((record) => ({ ...record, used: used.get(record.promotion_id) ?? 0 }));
}

export async function createCoupon(scope: Scope, sellerId: string, body: unknown) {
  const { parseCouponInput, storedCouponCode } = await loadRules();
  const input = await guard(() => parseCouponInput(body));
  const seller = await findSeller(scope, sellerId);
  const records = recordsOf(seller);
  if (records.some((record) => record.code === input.code)) {
    throw invalid("Ya tienes un cupón con ese código.");
  }
  const offers = await sellerOfferIds(scope, sellerId);
  if (!offers.length) throw invalid("Publica al menos un producto antes de crear un cupón.");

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
    { ...input, promotion_id: promotionId, active: true },
  ]);
  return listCoupons(scope, sellerId);
}

export async function setCouponActive(
  scope: Scope,
  sellerId: string,
  code: unknown,
  active: boolean,
) {
  const { normalizeCouponCode } = await loadRules();
  const plain = await guard(() => normalizeCouponCode(code));
  const seller = await findSeller(scope, sellerId);
  const records = recordsOf(seller);
  const record = records.find((entry) => entry.code === plain);
  if (!record) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cupón no encontrado.");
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
  await saveRecords(
    scope,
    seller,
    records.map((entry) => (entry === record ? { ...entry, active } : entry)),
  );
  return listCoupons(scope, sellerId);
}

/** Keeps the promotion's product rule equal to the store's current offers. */
async function syncScope(scope: Scope, sellerId: string, promotionId: string) {
  const offers = await sellerOfferIds(scope, sellerId);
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
  if (!rule) return;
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

type CartLine = { quantity: number; unit_price: number; offer_id: string | null };

async function readCart(scope: Scope, cartId: string, actorId: string | null) {
  const { data } = await graphOf(scope).graph({
    entity: "cart",
    fields: [
      "id",
      "customer_id",
      "customer.has_account",
      "email",
      "items.quantity",
      "items.unit_price",
      "items.metadata",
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
  const lines: CartLine[] = ((cart.items as Row[]) ?? []).map((item) => ({
    quantity: Number(item.quantity ?? 0),
    unit_price: Number(item.unit_price ?? 0),
    offer_id: typeof item.metadata?.offer_id === "string" ? item.metadata.offer_id : null,
  }));
  return { cart, lines };
}

async function buyerUses(scope: Scope, cart: Row, stored: string): Promise<number> {
  const filters = cart.customer_id
    ? { customer_id: cart.customer_id }
    : cart.email
      ? { email: cart.email }
      : null;
  if (!filters) return 0;
  const { data } = await graphOf(scope).graph({
    entity: "order",
    fields: ["id", "status", "items.adjustments.code"],
    filters,
    pagination: { take: 500 },
  });
  return data.filter(
    (order) =>
      order.status !== "canceled" &&
      ((order.items as Row[]) ?? []).some((item) =>
        ((item.adjustments as Row[]) ?? []).some((adjustment) => adjustment.code === stored),
      ),
  ).length;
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
  const { normalizeCouponCode, storedCouponCode, checkCoupon, couponLabel } = await loadRules();
  if (typeof input.cart_id !== "string" || !input.cart_id) throw invalid("Falta el carrito.");
  const { cart, lines } = await readCart(scope, input.cart_id, actorId);
  const code = await guard(() => normalizeCouponCode(input.code));

  const offerIds = [...new Set(lines.map((line) => line.offer_id).filter(Boolean))] as string[];
  const { data: offers } = offerIds.length
    ? await graphOf(scope).graph({
        entity: "offer",
        fields: ["id", "seller_id"],
        filters: { id: offerIds },
      })
    : { data: [] as Row[] };
  const sellerOf = new Map(offers.map((offer) => [offer.id as string, offer.seller_id as string]));

  for (const sellerId of new Set(sellerOf.values())) {
    // A store whose plan no longer has coupons keeps them saved, but they stop applying.
    const seller = await findSeller(scope, sellerId);
    if (!(await sellerHasModule(scope, seller, "coupons"))) continue;
    const record = recordsOf(seller).find((entry) => entry.code === code && entry.active);
    if (!record) continue;

    const subtotal = lines
      .filter((line) => line.offer_id && sellerOf.get(line.offer_id) === sellerId)
      .reduce((sum, line) => sum + line.unit_price * line.quantity, 0);
    const stored = storedCouponCode(storeKey(sellerId), code);
    const { data: promotions } = await graphOf(scope).graph({
      entity: "promotion",
      fields: ["id", "used"],
      filters: { id: record.promotion_id },
    });
    const verdict = checkCoupon(record, {
      now: new Date(),
      subtotal,
      total_uses: Number(promotions[0]?.used ?? 0),
      buyer_uses: await buyerUses(scope, cart, stored),
    });
    if (!verdict.ok) throw invalid(verdict.message);

    await syncScope(scope, sellerId, record.promotion_id);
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

/**
 * Coupons already in the cart that no longer meet their own rules: Medusa keeps discounting after
 * products are taken out below the minimum, or the coupon ends or is paused (AG-203).
 */
export async function brokenCoupons(scope: Scope, cartId: string) {
  const { data } = await graphOf(scope).graph({
    entity: "cart",
    fields: [
      "id",
      "completed_at",
      "customer_id",
      "email",
      "items.quantity",
      "items.unit_price",
      "items.metadata",
      "promotions.id",
      "promotions.code",
    ],
    filters: { id: cartId },
  });
  const cart = data[0];
  const promotions = ((cart?.promotions as Row[]) ?? []).filter(Boolean);
  // A completed cart is asked about again when its answer was lost: its coupon was already used.
  if (!cart || cart.completed_at || !promotions.length) return [];
  const { checkCoupon } = await loadRules();
  const items = (cart.items as Row[]) ?? [];
  const offerIds = [
    ...new Set(items.map((item) => item.metadata?.offer_id).filter((id) => typeof id === "string")),
  ];
  const { data: offers } = offerIds.length
    ? await graphOf(scope).graph({
        entity: "offer",
        fields: ["id", "seller_id"],
        filters: { id: offerIds },
      })
    : { data: [] as Row[] };
  const sellerOf = new Map(offers.map((offer) => [offer.id as string, offer.seller_id as string]));
  const broken: { stored: string; code: string; message: string }[] = [];
  for (const sellerId of new Set(sellerOf.values())) {
    const records = recordsOf(await findSeller(scope, sellerId));
    for (const promotion of promotions) {
      const record = records.find((entry) => entry.promotion_id === promotion.id);
      if (!record) continue;
      const { data: used } = await graphOf(scope).graph({
        entity: "promotion",
        fields: ["id", "used"],
        filters: { id: record.promotion_id },
      });
      const verdict = checkCoupon(record, {
        now: new Date(),
        subtotal: items
          .filter((item) => sellerOf.get(item.metadata?.offer_id) === sellerId)
          .reduce(
            (sum, item) => sum + Number(item.unit_price ?? 0) * Number(item.quantity ?? 0),
            0,
          ),
        total_uses: Number(used[0]?.used ?? 0),
        buyer_uses: await buyerUses(scope, cart, promotion.code as string),
      });
      if (!verdict.ok || !record.active)
        broken.push({
          stored: promotion.code as string,
          code: record.code,
          message: verdict.ok ? "La tienda ha pausado este cupón." : verdict.message,
        });
    }
  }
  return broken;
}

/** Takes off the cart the coupons that no longer apply and says why. */
export async function recheckCoupons(scope: Scope, cartId: unknown, actorId: string | null) {
  if (typeof cartId !== "string" || !cartId) throw invalid("Falta el carrito.");
  await readCart(scope, cartId, actorId);
  const broken = await brokenCoupons(scope, cartId);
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
  await readCart(scope, cartId, actorId);
  await updateCartSellerPromotionsWorkflow(scope as MedusaContainer).run({
    input: {
      cart_id: cartId,
      promo_codes: [],
      action: PromotionActions.REPLACE,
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
