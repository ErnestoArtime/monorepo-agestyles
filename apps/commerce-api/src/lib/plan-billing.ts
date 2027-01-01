import type { ILockingModule, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateProductsWorkflow, updateStoresWorkflow } from "@medusajs/medusa/core-flows";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { AGESTYLES_PRODUCT_EVENTS_MODULE } from "@agestyles/product-events";
import type { PlanPayment, StoreAccess, VisibilityCandidate } from "@agestyles/domain/plans" with {
  "resolution-mode": "import",
};
import { readDeliverySettings } from "./delivery";
import { readExchangeRate } from "./exchange-rate";
import { HIDDEN_FLAG } from "./plans";
import { notifyAdmins, notifySafely, notifySellerMembers } from "./notifications";

/**
 * AG-82: the life of a paid plan. A new store starts with the trial; a store reports a payment
 * («Ya pagué») in USD or CUP and the administration approves it, which extends the plan and, on
 * the store's first payment, gives the store that invited it a month. When a plan runs out the
 * store has the «Gratis» plan and, month after month without paying, its products above the
 * limit stop being shown (approved 4 dic 2026). Nothing is deleted: a hidden product goes back
 * to «published» as soon as the store pays.
 *
 * Kept in the seller's metadata: `agestyles_plan` (assignment), `agestyles_plan_payments`,
 * `agestyles_plan_keep` (products the store wants to keep visible), `agestyles_plan_credit`
 * (months earned by inviting) and `agestyles_plan_notices` (notices already sent). The payment
 * instructions live in the base store's metadata (`agestyles_plan_billing`).
 */
const PLANS_KEY = "agestyles_plans";
const ASSIGNMENT_KEY = "agestyles_plan";
const PAYMENTS_KEY = "agestyles_plan_payments";
const KEEP_KEY = "agestyles_plan_keep";
const CREDIT_KEY = "agestyles_plan_credit";
const NOTICES_KEY = "agestyles_plan_notices";
const BILLING_KEY = "agestyles_plan_billing";
const REFERRAL_KEY = "agestyles_referral";
const SCAN_LIMIT = 2000;
/** Twenty years of monthly payments: in practice the history is never cut. */
const MAX_PAYMENTS = 240;
const VIEWS_DAYS = 90;

type Rules = typeof import("@agestyles/domain/plans", { with: { "resolution-mode": "import" } });
let rules: Promise<Rules> | undefined;
const loadRules = () => (rules ??= import("@agestyles/domain/plans") as unknown as Promise<Rules>);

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

async function validated<T>(run: (rules: Rules) => T): Promise<T> {
  const loaded = await loadRules();
  try {
    return run(loaded);
  } catch (error) {
    if (error instanceof loaded.PlanError) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    }
    throw error;
  }
}

async function baseStore(scope: Scope): Promise<Row> {
  const { data } = await graphOf(scope).graph({ entity: "store", fields: ["id", "metadata"] });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Base store not found.");
  return data[0];
}

async function findSeller(scope: Scope, sellerId: string): Promise<Row> {
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "handle", "status", "metadata"],
    filters: { id: sellerId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  return data[0];
}

/** Writes some keys of a seller's metadata, re-reading it first so nothing else is lost. */
async function patchSeller(scope: Scope, sellerId: string, patch: Record<string, unknown>) {
  const seller = await findSeller(scope, sellerId);
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: { metadata: { ...(seller.metadata ?? {}), ...patch } },
    },
  });
}

const dateLabel = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "America/Havana",
      }).format(new Date(iso))
    : "";

async function cupRate(scope: Scope): Promise<number | null> {
  try {
    return (await readExchangeRate(scope as MedusaContainer))?.rate ?? null;
  } catch {
    return null;
  }
}

/* Payment instructions (administration) ------------------------------------------------- */

export type BillingSettings = { usd_instructions: string; cup_instructions: string };

export async function readBillingSettings(scope: Scope): Promise<BillingSettings> {
  const stored = ((await baseStore(scope)).metadata?.[BILLING_KEY] ??
    {}) as Partial<BillingSettings>;
  return {
    usd_instructions: typeof stored.usd_instructions === "string" ? stored.usd_instructions : "",
    cup_instructions: typeof stored.cup_instructions === "string" ? stored.cup_instructions : "",
  };
}

export async function writeBillingSettings(scope: Scope, body: unknown) {
  const raw = (body ?? {}) as Record<string, unknown>;
  const clean = (value: unknown, label: string) => {
    const result = String(value ?? "").trim();
    if (result.length > 600) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${label} admite hasta 600 caracteres.`,
      );
    }
    return result;
  };
  const settings: BillingSettings = {
    usd_instructions: clean(raw.usd_instructions, "Cómo pagar en USD"),
    cup_instructions: clean(raw.cup_instructions, "Cómo pagar en CUP"),
  };
  const store = await baseStore(scope);
  await updateStoresWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: store.id },
      update: { metadata: { ...(store.metadata ?? {}), [BILLING_KEY]: settings } },
    },
  });
  return settings;
}

/**
 * Whether the module «Tarifas de entrega propias» gives anything today: with a fixed price per
 * store everybody sets their own, and the plans must not promise it (AG-304).
 */
async function ownDeliveryRates(scope: Scope) {
  const { mode, allow_store_prices } = await readDeliverySettings(scope);
  return mode !== "fixed" && allow_store_prices;
}

/* Public price list ------------------------------------------------------------------------ */

/**
 * What the public «Planes» page shows: the plans a store can have (not archived, without the
 * trial, which is described apart), cheapest first, with today's CUP price. No store data.
 */
export async function readPublicPlans(scope: Scope) {
  const {
    readPlans,
    planCharge,
    TRIAL_PLAN_ID,
    TRIAL_DAYS,
    CUSTOM_PLAN_IDS,
    REFERRAL_REWARD_MONTHS,
  } = await loadRules();
  const [store, rate, deliveryRates] = await Promise.all([
    baseStore(scope),
    cupRate(scope),
    ownDeliveryRates(scope),
  ]);
  const plans = readPlans(store.metadata?.[PLANS_KEY]).filter((plan) => !plan.archived);
  const trial = plans.find((plan) => plan.id === TRIAL_PLAN_ID);
  return {
    plans: plans
      .filter((plan) => plan.id !== TRIAL_PLAN_ID)
      .sort((a, b) => (a.price_usd ?? Infinity) - (b.price_usd ?? Infinity))
      .map((plan) => ({
        id: plan.id,
        name: plan.name,
        description: plan.description,
        price_usd: plan.price_usd,
        custom: CUSTOM_PLAN_IDS.includes(plan.id),
        modules: plan.modules,
        limits: plan.limits,
        monthly: planCharge(plan, "monthly", rate),
        annual: planCharge(plan, "annual", rate),
      })),
    trial: trial ? { days: TRIAL_DAYS, modules: trial.modules, limits: trial.limits } : null,
    referral_months: REFERRAL_REWARD_MONTHS,
    cup_rate: rate,
    own_delivery_rates: deliveryRates,
  };
}

/* The store's view ------------------------------------------------------------------------- */

/** Everything «Mi plan» shows: access, what can be paid and how, payments and hidden products. */
export async function readStorePlan(scope: Scope, sellerId: string, now = new Date()) {
  const { readPlans, readAssignment, resolveAccess, payablePlans, planCharge, readPayments } =
    await loadRules();
  const [store, seller, rate, billing, deliveryRates] = await Promise.all([
    baseStore(scope),
    findSeller(scope, sellerId),
    cupRate(scope),
    readBillingSettings(scope),
    ownDeliveryRates(scope),
  ]);
  const plans = readPlans(store.metadata?.[PLANS_KEY]);
  const access = resolveAccess(plans, readAssignment(seller.metadata?.[ASSIGNMENT_KEY]), now);
  const hidden = await hiddenProducts(scope, sellerId);
  return {
    access,
    payable: payablePlans(plans).map((plan) => ({
      id: plan.id,
      name: plan.name,
      description: plan.description,
      modules: plan.modules,
      limits: plan.limits,
      monthly: planCharge(plan, "monthly", rate),
      annual: planCharge(plan, "annual", rate),
    })),
    cup_rate: rate,
    own_delivery_rates: deliveryRates,
    billing,
    payments: readPayments(seller.metadata?.[PAYMENTS_KEY]).slice(0, 10),
    credit_months: Number(seller.metadata?.[CREDIT_KEY] ?? 0) || 0,
    hidden_products: hidden.length,
    keep: (seller.metadata?.[KEEP_KEY] as string[] | undefined) ?? [],
  };
}

/** One change of a store's payments at a time: approving twice at once gave two periods (AG-203). */
const withPayments = <T>(scope: Scope, sellerId: string, work: () => Promise<T>) =>
  (scope.resolve(Modules.LOCKING) as ILockingModule).execute(
    `agestyles-plan-payment:${sellerId}`,
    work,
    { timeout: 20 },
  );

/** «Ya pagué»: the store reports a payment; the administration checks it. */
export const reportPayment = (scope: Scope, sellerId: string, body: unknown) =>
  withPayments(scope, sellerId, () => reportPaymentAlone(scope, sellerId, body));

async function reportPaymentAlone(scope: Scope, sellerId: string, body: unknown) {
  const { readPlans, readPayments, parsePaymentReport } = await loadRules();
  const [store, seller, rate] = await Promise.all([
    baseStore(scope),
    findSeller(scope, sellerId),
    cupRate(scope),
  ]);
  const payments = readPayments(seller.metadata?.[PAYMENTS_KEY]);
  if (payments.some((payment) => payment.status === "pending")) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Ya tienes un pago por revisar. Espera a que AgeStyles lo confirme.",
    );
  }
  const id = `ppay_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const payment = await validated(() =>
    parsePaymentReport(body, readPlans(store.metadata?.[PLANS_KEY]), rate, new Date(), id),
  );
  await patchSeller(scope, sellerId, {
    [PAYMENTS_KEY]: [payment, ...payments].slice(0, MAX_PAYMENTS),
  });
  await notifySafely("plan payment reported", () =>
    notifyAdmins(scope, {
      event_code: "admin_plan_payment",
      params: { store: String(seller.name ?? "") },
      key: ["plan-payment", payment.id],
    }),
  );
  return payment;
}

/** Products the store wants to keep visible if some have to be hidden (up to its limit). */
export async function setKeptProducts(scope: Scope, sellerId: string, body: unknown) {
  const ids = (body as { product_ids?: unknown } | undefined)?.product_ids;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string") || ids.length > 2000) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Lista de productos no válida.");
  }
  const own = new Set((await ownProducts(scope, sellerId)).map((product) => product.id));
  const keep = [...new Set(ids as string[])].filter((id) => own.has(id));
  await patchSeller(scope, sellerId, { [KEEP_KEY]: keep });
  await syncProductVisibility(scope, sellerId);
  return keep;
}

/* Administration --------------------------------------------------------------------------- */

/** Every payment waiting for a decision, newest first. */
export async function listPendingPayments(scope: Scope) {
  const { readPayments } = await loadRules();
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "metadata"],
    pagination: { take: SCAN_LIMIT },
  });
  return data
    .flatMap((seller) =>
      readPayments(seller.metadata?.[PAYMENTS_KEY])
        .filter((payment) => payment.status === "pending")
        .map((payment) => ({
          ...payment,
          seller_id: String(seller.id),
          store: String(seller.name),
        })),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Approves (extends the plan, rewards the inviter on the store's first payment, shows hidden
 * products again) or rejects (with a reason the store reads) one reported payment.
 */
export const decidePayment = (scope: Scope, sellerId: string, body: unknown) =>
  withPayments(scope, sellerId, () => decidePaymentAlone(scope, sellerId, body));

/** A payment in hand (AG-253): recorded and approved at once, on the same path as the others. */
export const registerPayment = (scope: Scope, sellerId: string, body: unknown) =>
  withPayments(scope, sellerId, async () => {
    const { readPlans, readPayments, parseRegisteredPayment } = await loadRules();
    const [store, seller, rate] = await Promise.all([
      baseStore(scope),
      findSeller(scope, sellerId),
      cupRate(scope),
    ]);
    const payments = readPayments(seller.metadata?.[PAYMENTS_KEY]);
    const payment = await validated(() =>
      parseRegisteredPayment(body, readPlans(store.metadata?.[PLANS_KEY]), rate, new Date()),
    );
    // The same press sent twice: it is already there and the plan already lasts longer.
    if (payments.some(({ id }) => id === payment.id)) return;
    if (payments.some(({ status }) => status === "pending"))
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "La tienda ha informado de un pago que espera tu revisión. Decide ese primero para no cobrarlo dos veces.",
      );
    await approve(scope, seller, [payment, ...payments].slice(0, MAX_PAYMENTS), payment);
  });

/** Every payment that extended a plan, newest first (AG-253). */
export async function listCollectedPayments(scope: Scope) {
  const { readPayments } = await loadRules();
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "metadata"],
    pagination: { take: SCAN_LIMIT },
  });
  return data
    .flatMap((seller) =>
      readPayments(seller.metadata?.[PAYMENTS_KEY])
        .filter((payment) => payment.status === "approved")
        .map((payment) => ({
          ...payment,
          seller_id: String(seller.id),
          store: String(seller.name),
        })),
    )
    .sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? ""));
}

async function decidePaymentAlone(scope: Scope, sellerId: string, body: unknown) {
  const { readPayments } = await loadRules();
  const raw = (body ?? {}) as { payment_id?: unknown; decision?: unknown; reason?: unknown };
  const seller = await findSeller(scope, sellerId);
  const payments = readPayments(seller.metadata?.[PAYMENTS_KEY]);
  const payment = payments.find((item) => item.id === raw.payment_id);
  if (!payment || payment.status !== "pending") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ese pago ya no está por revisar.");
  }
  const now = new Date();
  if (raw.decision === "reject") {
    const reason = String(raw.reason ?? "").trim();
    if (reason.length < 3 || reason.length > 200) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Escribe el motivo del rechazo (de 3 a 200 caracteres).",
      );
    }
    await patchSeller(scope, sellerId, {
      [PAYMENTS_KEY]: payments.map((item) =>
        item.id === payment.id
          ? { ...item, status: "rejected", reason, decided_at: now.toISOString() }
          : item,
      ),
    });
    await notifySafely("plan payment rejected", () =>
      notifySellerMembers(scope, {
        event_code: "seller_plan_payment_decided",
        seller_id: sellerId,
        params: { decision: "rejected", reason },
        key: ["plan-payment-decided", payment.id],
      }),
    );
    return;
  }
  if (raw.decision !== "approve") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige aprobar o rechazar.");
  }
  await approve(scope, seller, payments, payment, now);
}

async function approve(
  scope: Scope,
  seller: Row,
  payments: PlanPayment[],
  payment: PlanPayment,
  now = new Date(),
) {
  const { readAssignment, extendAssignment, PERIOD_MONTHS, readPlans } = await loadRules();
  const sellerId = String(seller.id);
  const plans = readPlans((await baseStore(scope)).metadata?.[PLANS_KEY]);
  const plan = plans.find((item) => item.id === payment.plan_id);
  if (!plan) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "El plan de ese pago ya no existe.");
  }
  // Months earned by inviting are spent with the next payment.
  const credit = Number(seller.metadata?.[CREDIT_KEY] ?? 0) || 0;
  const assignment = extendAssignment(
    readAssignment(seller.metadata?.[ASSIGNMENT_KEY]),
    plan.id,
    PERIOD_MONTHS[payment.period] + credit,
    now,
  );
  const firstPayment = !payments.some((item) => item.status === "approved");
  await patchSeller(scope, sellerId, {
    [ASSIGNMENT_KEY]: assignment,
    [CREDIT_KEY]: 0,
    [PAYMENTS_KEY]: payments.map((item) =>
      item.id === payment.id
        ? { ...item, status: "approved", plan_name: plan.name, decided_at: now.toISOString() }
        : item,
    ),
  });
  await syncProductVisibility(scope, sellerId, now);
  await notifySafely("plan payment approved", () =>
    notifySellerMembers(scope, {
      event_code: "seller_plan_payment_decided",
      seller_id: sellerId,
      params: { decision: "approved", plan: plan.name, date: dateLabel(assignment.ends_at) },
      key: ["plan-payment-decided", payment.id],
    }),
  );
  if (firstPayment) await rewardInviter(scope, seller, now);
}

/** One month for the store that invited this one, once, when this one pays for the first time. */
async function rewardInviter(scope: Scope, invited: Row, now: Date) {
  const { REFERRAL_REWARD_MONTHS, readAssignment, readPlans, resolveAccess, addMonths } =
    await loadRules();
  const referral = invited.metadata?.[REFERRAL_KEY] as { by?: string; rewarded_at?: string } | null;
  if (!referral?.by || referral.rewarded_at) return;
  await patchSeller(scope, String(invited.id), {
    [REFERRAL_KEY]: { ...referral, rewarded_at: now.toISOString() },
  });
  const inviter = await findSeller(scope, referral.by).catch(() => null);
  if (!inviter) return;
  const plans = readPlans((await baseStore(scope)).metadata?.[PLANS_KEY]);
  const assignment = readAssignment(inviter.metadata?.[ASSIGNMENT_KEY]);
  const access = resolveAccess(plans, assignment, now);
  const paidAndRunning =
    assignment && !access.unrestricted && !access.expired && (access.plan.price_usd ?? 0) > 0;
  if (paidAndRunning && assignment.ends_at) {
    // Its paid plan simply lasts a month more.
    await patchSeller(scope, String(inviter.id), {
      [ASSIGNMENT_KEY]: {
        ...assignment,
        ends_at: addMonths(assignment.ends_at, REFERRAL_REWARD_MONTHS),
        updated_at: now.toISOString(),
      },
    });
  } else {
    // Free, trial, ended or without plan: the month waits for its next payment.
    const credit = Number(inviter.metadata?.[CREDIT_KEY] ?? 0) || 0;
    await patchSeller(scope, String(inviter.id), { [CREDIT_KEY]: credit + REFERRAL_REWARD_MONTHS });
  }
  await notifySafely("plan referral reward", () =>
    notifySellerMembers(scope, {
      event_code: "seller_plan_reward",
      seller_id: String(inviter.id),
      params: { store: String(invited.name ?? "") },
      key: ["plan-reward", String(invited.id)],
    }),
  );
}

/** A new store starts with the trial, when the «Prueba» plan exists and it has no plan yet. */
export async function startTrial(scope: Scope, sellerId: string) {
  try {
    const { readPlans, trialAssignment, TRIAL_PLAN_ID } = await loadRules();
    const plans = readPlans((await baseStore(scope)).metadata?.[PLANS_KEY]);
    if (!plans.some((plan) => plan.id === TRIAL_PLAN_ID && !plan.archived)) return;
    const seller = await findSeller(scope, sellerId);
    if (seller.metadata?.[ASSIGNMENT_KEY]) return;
    await patchSeller(scope, sellerId, { [ASSIGNMENT_KEY]: trialAssignment(new Date()) });
  } catch {
    // Never block a registration over the trial: without plan the store keeps everything.
  }
}

/* Showing and hiding products --------------------------------------------------------------- */

type OwnProduct = { id: string; status: string; created_at: string; metadata: Row | null };

/** Products this store created (Mercur's ownership rule) with their status. */
async function ownProducts(scope: Scope, sellerId: string): Promise<OwnProduct[]> {
  const { data: actions } = await graphOf(scope).graph({
    entity: "product_change_action",
    fields: ["product_id"],
    filters: { action: "PRODUCT_ADD", product_change: { created_by: sellerId } },
  });
  const ids = [...new Set(actions.map((row) => row.product_id).filter(Boolean))] as string[];
  if (!ids.length) return [];
  const { data } = await graphOf(scope).graph({
    entity: "product",
    fields: ["id", "status", "created_at", "metadata"],
    filters: { id: ids },
  });
  return data.map((row) => ({
    id: String(row.id),
    status: String(row.status),
    created_at: new Date(row.created_at).toISOString(),
    metadata: row.metadata ?? null,
  }));
}

async function hiddenProducts(scope: Scope, sellerId: string) {
  return (await ownProducts(scope, sellerId)).filter((product) => product.metadata?.[HIDDEN_FLAG]);
}

/** Products another store also sells: hiding them would hide that store's offer too. */
async function sharedProducts(scope: Scope, sellerId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["product_id", "seller_id"],
    filters: { product_id: ids },
  });
  return new Set(
    data.filter((offer) => offer.seller_id !== sellerId).map((offer) => String(offer.product_id)),
  );
}

async function viewsByProduct(scope: Scope, sellerId: string, ids: string[]) {
  const views = new Map<string, number>();
  if (!ids.length) return views;
  try {
    const service = scope.resolve(AGESTYLES_PRODUCT_EVENTS_MODULE) as unknown as {
      listProductEvents: (
        filters: Record<string, unknown>,
        options?: Record<string, unknown>,
      ) => Promise<{ product_id: string | null }[]>;
    };
    const since = new Date(Date.now() - VIEWS_DAYS * 86_400_000);
    const events = await service.listProductEvents(
      { seller_id: sellerId, type: "product_view", product_id: ids, created_at: { $gte: since } },
      { take: 50_000, select: ["product_id"] },
    );
    for (const event of events) {
      if (event.product_id) views.set(event.product_id, (views.get(event.product_id) ?? 0) + 1);
    }
  } catch {
    // Without statistics every product counts as unseen; the newest stay visible.
  }
  return views;
}

/**
 * Puts the store's products where its plan says: while the plan runs (or the store has none),
 * every product the plan hid is published again; after it runs out, month by month, the right
 * number of products above the limit are hidden. Returns how many it hid and showed.
 */
export async function syncProductVisibility(scope: Scope, sellerId: string, now = new Date()) {
  const { readPlans, readAssignment, resolveAccess, productsToHide } = await loadRules();
  const [store, seller, products] = await Promise.all([
    baseStore(scope),
    findSeller(scope, sellerId),
    ownProducts(scope, sellerId),
  ]);
  const access = resolveAccess(
    readPlans(store.metadata?.[PLANS_KEY]),
    readAssignment(seller.metadata?.[ASSIGNMENT_KEY]),
    now,
  );
  const hiddenByPlan = products.filter((product) => product.metadata?.[HIDDEN_FLAG]);
  // Only what buyers can see (or saw before the plan hid it) counts; drafts the store keeps
  // aside are not touched. Products another store also sells are never hidden.
  const visible = products.filter((product) => product.status === "published");
  const shared = await sharedProducts(
    scope,
    sellerId,
    visible.map((product) => product.id),
  );
  const candidatesRaw = [...visible.filter((product) => !shared.has(product.id)), ...hiddenByPlan];
  let target = new Set<string>();
  if (access.expired) {
    const keep = new Set((seller.metadata?.[KEEP_KEY] as string[] | undefined) ?? []);
    const views = await viewsByProduct(
      scope,
      sellerId,
      candidatesRaw.map((product) => product.id),
    );
    const candidates: VisibilityCandidate[] = candidatesRaw.map((product) => ({
      id: product.id,
      views: views.get(product.id) ?? 0,
      keep: keep.has(product.id),
      created_at: product.created_at,
    }));
    // The limit counts every product the store shows, shared ones too, but only its own can be
    // hidden: the room left for its own is the limit minus the shared ones it shows.
    const sharedShown = visible.length - (candidatesRaw.length - hiddenByPlan.length);
    const limit =
      access.limits.products === null ? null : Math.max(0, access.limits.products - sharedShown);
    target = new Set(productsToHide(candidates, limit, access.unpaid_month));
  }
  const toHide = candidatesRaw.filter(
    (product) => target.has(product.id) && product.status === "published",
  );
  const toShow = hiddenByPlan.filter((product) => !target.has(product.id));
  const updates = [
    ...toHide.map((product) => ({
      id: product.id,
      status: "draft" as const,
      metadata: { ...(product.metadata ?? {}), [HIDDEN_FLAG]: { at: now.toISOString() } },
    })),
    // Medusa merges the metadata it receives: a key left out stays, an empty one is removed.
    ...toShow.map((product) => ({
      id: product.id,
      // One the store archived meanwhile stays out of sight (AG-249).
      status: product.metadata?.agestyles_archived_at ? ("draft" as const) : ("published" as const),
      metadata: { ...(product.metadata ?? {}), [HIDDEN_FLAG]: "" },
    })),
  ];
  if (updates.length) {
    await updateProductsWorkflow(scope as MedusaContainer).run({ input: { products: updates } });
  }
  return { hidden: toHide.length, shown: toShow.length, access };
}

/* The daily run ----------------------------------------------------------------------------- */

const NOTICE_EVENT = {
  expires_soon: "seller_plan_expires_soon",
  expired: "seller_plan_expired",
  hiding_half: "seller_plan_hiding",
  hiding_all: "seller_plan_hiding",
} as const;

/** For every store with a plan: show or hide products and send the notice that is due. */
export async function runPlanLifecycle(scope: Scope, now = new Date()) {
  const { readAssignment, planNotice } = await loadRules();
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "metadata"],
    pagination: { take: SCAN_LIMIT },
  });
  let hidden = 0;
  let shown = 0;
  let notices = 0;
  for (const row of data) {
    const sellerId = String(row.id);
    // A store without plan only matters if a plan had hidden something before it was removed.
    if (!readAssignment(row.metadata?.[ASSIGNMENT_KEY])) {
      if (!(await hiddenProducts(scope, sellerId)).length) continue;
    }
    const result = await syncProductVisibility(scope, sellerId, now);
    hidden += result.hidden;
    shown += result.shown;
    const due = planNotice(result.access, now);
    const sent = (row.metadata?.[NOTICES_KEY] as string[] | undefined) ?? [];
    if (due && !sent.includes(due.key)) {
      await notifySafely("plan notice", () =>
        notifySellerMembers(scope, {
          event_code: NOTICE_EVENT[due.notice],
          seller_id: sellerId,
          params: {
            plan: result.access.expired_plan?.name ?? result.access.plan.name,
            fallback: result.access.plan.name,
            date: dateLabel(result.access.ends_at),
            count: result.hidden || undefined,
          },
          key: ["plan-notice", due.key],
        }),
      );
      await patchSeller(scope, sellerId, { [NOTICES_KEY]: [due.key, ...sent].slice(0, 12) });
      notices += 1;
    }
  }
  return { hidden, shown, notices };
}

export type { PlanPayment, StoreAccess };
