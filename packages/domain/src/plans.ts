/**
 * AG-82: plans and modules. What a store can use is decided by a plan (a set of modules plus
 * limits) and, for one store, by additions, removals and limit changes on top of its plan. Pure
 * rules shared by the API (which enforces them), Negocio (which shows what is included and lets
 * the administration edit plans) and tests.
 *
 * The modules are fixed in code because each one is tied to real routes and screens; the plans
 * are data the administration edits without a deploy. A store with no plan keeps everything
 * (the platform as it was before plans), so introducing plans never takes anything away by itself.
 */

import { havanaMoment } from "@agestyles/domain/havana";

export class PlanError extends Error {}

export type ModuleGroup = "vender" | "atraer" | "gestionar" | "aspecto";

export type ModuleDefinition = {
  key: string;
  label: string;
  description: string;
  group: ModuleGroup;
  /** Vendor API paths (prefixes under `/vendor/agestyles/`) that belong to this module only. */
  routes: readonly string[];
  /** Reading stays open (only changes are gated): a base screen shows the current setting. */
  readOpen?: boolean;
};

/** Every module that can be switched on or off. The catalog, orders, inventory and its movements
 * (stock changes go through them), store information, team, notifications and sharing the store
 * are the base of the platform and are always on. */
export const MODULES = [
  {
    key: "delivery",
    label: "Tarifas de entrega propias",
    description:
      "Fijar tus propios precios de entrega por municipio o distancia. Sin esto, la entrega usa las tarifas de AgeStyles.",
    group: "vender",
    routes: ["delivery"],
  },
  {
    key: "whatsapp_catalog",
    label: "Solo catálogo y WhatsApp",
    description: "Recibir los pedidos por WhatsApp en lugar del pago en la plataforma.",
    group: "vender",
    routes: ["sales-mode"],
    readOpen: true,
  },
  {
    key: "coupons",
    label: "Cupones",
    description: "Descuentos con código, fechas, mínimo y usos por comprador.",
    group: "atraer",
    routes: ["coupons"],
  },
  {
    key: "referrals",
    label: "Invitar negocios",
    description: "Enlace de invitación y lista de negocios invitados.",
    group: "atraer",
    routes: ["referrals"],
  },
  {
    key: "store_design",
    label: "Diseño de la tienda",
    description: "Estructura, color, tarjeta y cabecera de la página pública.",
    group: "aspecto",
    routes: ["store-template"],
  },
  {
    key: "subdomain",
    label: "Dirección web propia",
    description: "Pedir una dirección propia para la tienda.",
    group: "aspecto",
    routes: ["subdomain"],
  },
  {
    key: "analytics",
    label: "Análisis",
    description: "Visitas, clics y productos más vistos.",
    group: "gestionar",
    routes: ["analytics"],
  },
  {
    key: "pos",
    label: "Punto de venta",
    description: "Ventas presenciales desde la app.",
    group: "vender",
    routes: ["pos"],
  },
  {
    key: "sales_agents",
    label: "Agentes de venta y comisiones",
    description: "Vendedores que venden por la tienda a cambio de una comisión.",
    group: "vender",
    routes: [
      "sales-agents",
      "agent-sales",
      "commission-rules",
      "commission-withdrawals",
      "commissions",
    ],
  },
  {
    key: "ai_studio",
    label: "Estudio con IA",
    description: "Descripciones de producto y fondos de foto con IA.",
    group: "gestionar",
    routes: ["ai-studio"],
  },
  {
    key: "catalog_import",
    label: "Importar desde Excel",
    description: "Subir el catálogo desde una hoja de Excel o CSV.",
    group: "gestionar",
    routes: [],
  },
] as const satisfies readonly ModuleDefinition[];

export type ModuleKey = (typeof MODULES)[number]["key"];
export const MODULE_KEYS = MODULES.map((module) => module.key) as ModuleKey[];

export const MODULE_GROUP_LABEL: Record<ModuleGroup, string> = {
  vender: "Vender",
  atraer: "Atraer clientes",
  gestionar: "Gestionar",
  aspecto: "Aspecto de la tienda",
};

export function moduleLabel(key: string): string {
  return MODULES.find((module) => module.key === key)?.label ?? "Función";
}

export function isModuleKey(value: unknown): value is ModuleKey {
  return typeof value === "string" && (MODULE_KEYS as string[]).includes(value);
}

/** Which module a vendor path belongs to, or `null` when it is part of the always-on base. */
export function moduleForVendorPath(path: string): ModuleKey | null {
  const match = /^\/vendor\/agestyles\/([a-z0-9-]+)(?:\/|$)/.exec(path.split("?")[0] ?? "");
  if (!match) return null;
  const segment = match[1];
  for (const module of MODULES) {
    if ((module.routes as readonly string[]).includes(segment!)) return module.key;
  }
  return null;
}

/** The module a vendor request needs, or `null` when it is free (base, or reading an open one). */
export function moduleForVendorRequest(method: string, path: string): ModuleKey | null {
  const key = moduleForVendorPath(path);
  if (!key) return null;
  const definition = MODULES.find((module) => module.key === key) as ModuleDefinition;
  if (definition.readOpen && ["GET", "HEAD"].includes(method.toUpperCase())) return null;
  return key;
}

/* Limits ---------------------------------------------------------------------------------- */

export const LIMIT_KEYS = ["products", "images_per_product", "members"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
/** `null` = without limit. */
export type Limits = Record<LimitKey, number | null>;

export const LIMIT_LABEL: Record<LimitKey, string> = {
  products: "Productos",
  images_per_product: "Fotos por producto",
  members: "Usuarios del equipo",
};

export const NO_LIMITS: Limits = { products: null, images_per_product: null, members: null };

/* Plans ----------------------------------------------------------------------------------- */

export type Plan = {
  id: string;
  name: string;
  description: string;
  /** Reference monthly price in USD, shown to stores; billing is a separate decision. */
  price_usd: number | null;
  modules: ModuleKey[];
  limits: Limits;
  /** A plan that cannot be assigned any more stays readable for the stores that have it. */
  archived: boolean;
};

/** What a store without a plan has: every module and no limits. */
export const UNRESTRICTED_PLAN: Plan = {
  id: "completo",
  name: "Completo",
  description: "Todas las funciones, sin límites. Lo tienen las tiendas sin plan asignado.",
  price_usd: null,
  modules: [...MODULE_KEYS],
  limits: { ...NO_LIMITS },
  archived: false,
};

function text(value: unknown, label: string, max: number, required = true): string {
  const result = String(value ?? "").trim();
  if (required && !result) throw new PlanError(`${label} es obligatorio.`);
  if (result.length > max) throw new PlanError(`${label} admite hasta ${max} caracteres.`);
  return result;
}

function optionalCount(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 1_000_000) {
    throw new PlanError(`${label}: indica un número entero o déjalo vacío para no limitar.`);
  }
  return number;
}

function parseLimits(value: unknown, partial: boolean): Partial<Limits> {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const limits: Partial<Limits> = {};
  for (const key of LIMIT_KEYS) {
    if (partial && !(key in raw)) continue;
    limits[key] = optionalCount(raw[key], LIMIT_LABEL[key]);
  }
  return limits;
}

function parseModules(value: unknown): ModuleKey[] {
  if (!Array.isArray(value)) return [];
  const modules = value.filter(isModuleKey);
  return MODULE_KEYS.filter((key) => modules.includes(key));
}

/** «Plan Básico» → «plan-basico». */
export function planIdFrom(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Reads one plan typed by the administration. Throws `PlanError` with a message to show as is. */
export function parsePlan(body: unknown): Plan {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = text(raw.name, "El nombre", 40);
  const id = typeof raw.id === "string" && raw.id ? planIdFrom(raw.id) : planIdFrom(name);
  if (!id) throw new PlanError("El nombre debe tener letras o números.");
  if (id === UNRESTRICTED_PLAN.id) {
    throw new PlanError("«Completo» es el plan de las tiendas sin plan; usa otro nombre.");
  }
  let price: number | null = null;
  if (raw.price_usd !== undefined && raw.price_usd !== null && raw.price_usd !== "") {
    price = Number(String(raw.price_usd).replace(",", "."));
    if (!Number.isFinite(price) || price < 0 || price > 10_000) {
      throw new PlanError("El precio no es válido.");
    }
    price = Math.round(price * 100) / 100;
  }
  return {
    id,
    name,
    description: text(raw.description, "La descripción", 240, false),
    price_usd: price,
    modules: parseModules(raw.modules),
    limits: { ...NO_LIMITS, ...parseLimits(raw.limits, false) },
    archived: raw.archived === true,
  };
}

/** Reads the stored plan list, dropping anything malformed instead of failing. */
export function readPlans(value: unknown): Plan[] {
  if (!Array.isArray(value)) return [];
  const plans: Plan[] = [];
  for (const item of value) {
    try {
      const plan = parsePlan(item);
      if (!plans.some((other) => other.id === plan.id)) plans.push(plan);
    } catch {
      // A broken stored plan is skipped; the stores that pointed at it fall back to «Completo».
    }
  }
  return plans;
}

/** Adds or replaces one plan in the list. */
export function upsertPlan(plans: readonly Plan[], plan: Plan): Plan[] {
  const index = plans.findIndex((other) => other.id === plan.id);
  if (index < 0) {
    if (plans.length >= 20) throw new PlanError("Hay demasiados planes: archiva alguno antes.");
    return [...plans, plan];
  }
  return plans.map((other, at) => (at === index ? plan : other));
}

/**
 * The plans Ernesto approved on 4 dic 2026 (AG-82; «Emprendedor» grew on 28 dic, AG-221), as the starting data the administration
 * creates once in «Planes» and may edit afterwards. «Prueba» is what a new store gets for 30 days.
 */
export const INITIAL_PLANS: readonly Omit<Plan, "archived">[] = [
  {
    id: "gratis",
    name: "Gratis",
    description: "Para empezar: tu catálogo en el marketplace y pedidos por WhatsApp.",
    price_usd: 0,
    modules: ["whatsapp_catalog", "referrals"],
    limits: { products: 20, images_per_product: 2, members: 1 },
  },
  {
    id: "emprendedor",
    name: "Emprendedor",
    description: "Para vender cada día: gestores, cupones, entrega propia, Excel y análisis.",
    price_usd: 3,
    modules: [
      "delivery",
      "whatsapp_catalog",
      "coupons",
      "referrals",
      "store_design",
      "analytics",
      "sales_agents",
      "catalog_import",
    ],
    limits: { products: 300, images_per_product: 4, members: 4 },
  },
  {
    id: "negocio",
    name: "Negocio",
    description: "Para crecer: ayuda con IA, dirección propia y más productos.",
    price_usd: 6,
    modules: [...MODULE_KEYS],
    limits: { products: 1500, images_per_product: 8, members: 5 },
  },
  {
    id: "empresa",
    name: "Empresa",
    description: "A medida, sin límites y con atención directa. Desde 12 USD al mes.",
    price_usd: 12,
    modules: [...MODULE_KEYS],
    limits: { ...NO_LIMITS },
  },
  {
    id: "prueba",
    name: "Prueba",
    description: "30 días con todo lo de Emprendedor más el Estudio con IA.",
    price_usd: 0,
    modules: [
      "delivery",
      "whatsapp_catalog",
      "coupons",
      "referrals",
      "store_design",
      "analytics",
      "sales_agents",
      "ai_studio",
      "catalog_import",
    ],
    limits: { products: 300, images_per_product: 4, members: 4 },
  },
];

/* Assignment to one store ------------------------------------------------------------------ */

export type PlanAssignment = {
  plan_id: string;
  /** Modules this store gets on top of its plan. */
  add: ModuleKey[];
  /** Modules of the plan this store does not get. */
  remove: ModuleKey[];
  /** Limits that replace the plan's for this store (only the ones given). */
  limits: Partial<Limits>;
  starts_at: string | null;
  ends_at: string | null;
  note: string;
  updated_at: string | null;
};

function optionalDate(value: unknown, label: string, end = false): string | null {
  if (value === undefined || value === null || value === "") return null;
  const date = havanaMoment(value, end);
  if (!date) throw new PlanError(`${label} no es una fecha válida.`);
  return date.toISOString();
}

/** Reads what the administration assigns to a store. Throws `PlanError`. */
export function parseAssignment(body: unknown, plans: readonly Plan[]): PlanAssignment {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const planId = String(raw.plan_id ?? "").trim();
  const plan = plans.find((candidate) => candidate.id === planId);
  if (!plan) throw new PlanError("Elige un plan de la lista.");
  if (plan.archived) throw new PlanError("Ese plan está archivado y no se puede asignar.");
  const add = parseModules(raw.add).filter((key) => !plan.modules.includes(key));
  const remove = parseModules(raw.remove).filter((key) => plan.modules.includes(key));
  const startsAt = optionalDate(raw.starts_at, "La fecha de inicio");
  const endsAt = optionalDate(raw.ends_at, "La fecha de fin", true);
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new PlanError("La fecha de fin debe ser posterior a la de inicio.");
  }
  return {
    plan_id: plan.id,
    add,
    remove,
    limits: parseLimits(raw.limits, true),
    starts_at: startsAt,
    ends_at: endsAt,
    note: text(raw.note, "La nota", 240, false),
    updated_at: null,
  };
}

/** Reads a stored assignment; `null` when there is none or it is unusable. */
export function readAssignment(value: unknown): PlanAssignment | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.plan_id !== "string" || !raw.plan_id) return null;
  const limits: Partial<Limits> = {};
  const rawLimits = (raw.limits && typeof raw.limits === "object" ? raw.limits : {}) as Record<
    string,
    unknown
  >;
  for (const key of LIMIT_KEYS) {
    if (!(key in rawLimits)) continue;
    const number = rawLimits[key];
    limits[key] =
      typeof number === "number" && Number.isInteger(number) && number >= 0 ? number : null;
  }
  const date = (input: unknown) =>
    typeof input === "string" && !Number.isNaN(new Date(input).getTime()) ? input : null;
  return {
    plan_id: raw.plan_id,
    add: parseModules(raw.add),
    remove: parseModules(raw.remove),
    limits,
    starts_at: date(raw.starts_at),
    ends_at: date(raw.ends_at),
    note: typeof raw.note === "string" ? raw.note.slice(0, 240) : "",
    updated_at: date(raw.updated_at),
  };
}

/* What a store can use ---------------------------------------------------------------------- */

export type StoreAccess = {
  plan: Pick<Plan, "id" | "name" | "description" | "price_usd">;
  /** `true` when the store has no plan (or its plan no longer exists) and keeps everything. */
  unrestricted: boolean;
  modules: ModuleKey[];
  limits: Limits;
  /** What differs from the plan for this store, to show it. */
  added: ModuleKey[];
  removed: ModuleKey[];
  starts_at: string | null;
  ends_at: string | null;
  /** The paid plan ran out: the store has the fallback plan («Gratis») until it pays again. */
  expired: boolean;
  /** The plan that ran out, while `expired`. */
  expired_plan: Pick<Plan, "id" | "name" | "price_usd"> | null;
  /** 1 = first month without paying, 2 = second… (0 when not expired). */
  unpaid_month: number;
};

/** The plan a store falls to when its plan runs out without payment (AG-82). */
export const FALLBACK_PLAN_ID = "gratis";
/** The plan a new store starts with, and for how long. */
export const TRIAL_PLAN_ID = "prueba";
export const TRIAL_DAYS = 30;
/** Months given to a store for each store it invited that pays its first month. */
export const REFERRAL_REWARD_MONTHS = 1;

const DAY = 86_400_000;

/** Months without paying: 1 during the first 30 days after the end, 2 during the next 30… */
export function unpaidMonth(endsAt: string | null, now: Date): number {
  if (!endsAt) return 0;
  const late = now.getTime() - new Date(endsAt).getTime();
  return late <= 0 ? 0 : Math.floor(late / (30 * DAY)) + 1;
}

/** The modules and limits a store has right now. */
export function resolveAccess(
  plans: readonly Plan[],
  assignment: PlanAssignment | null,
  now: Date = new Date(),
): StoreAccess {
  const plan = assignment ? plans.find((candidate) => candidate.id === assignment.plan_id) : null;
  if (!assignment || !plan) {
    return {
      plan: {
        id: UNRESTRICTED_PLAN.id,
        name: UNRESTRICTED_PLAN.name,
        description: UNRESTRICTED_PLAN.description,
        price_usd: null,
      },
      unrestricted: true,
      modules: [...MODULE_KEYS],
      limits: { ...NO_LIMITS },
      added: [],
      removed: [],
      starts_at: null,
      ends_at: null,
      expired: false,
      expired_plan: null,
      unpaid_month: 0,
    };
  }
  const month = unpaidMonth(assignment.ends_at, now);
  if (month > 0) {
    // Ran out: the fallback plan's modules and limits, without this store's own changes. With no
    // fallback plan defined the store keeps only the base of the platform.
    const fallback = plans.find((candidate) => candidate.id === FALLBACK_PLAN_ID);
    return {
      plan: fallback
        ? {
            id: fallback.id,
            name: fallback.name,
            description: fallback.description,
            price_usd: fallback.price_usd,
          }
        : { id: "vencido", name: "Vencido", description: "", price_usd: null },
      unrestricted: false,
      modules: fallback ? [...fallback.modules] : [],
      limits: fallback ? { ...fallback.limits } : { ...NO_LIMITS },
      added: [],
      removed: [],
      starts_at: assignment.starts_at,
      ends_at: assignment.ends_at,
      expired: true,
      expired_plan: { id: plan.id, name: plan.name, price_usd: plan.price_usd },
      unpaid_month: month,
    };
  }
  const modules = MODULE_KEYS.filter(
    (key) =>
      (plan.modules.includes(key) || assignment.add.includes(key)) &&
      !assignment.remove.includes(key),
  );
  return {
    plan: {
      id: plan.id,
      name: plan.name,
      description: plan.description,
      price_usd: plan.price_usd,
    },
    unrestricted: false,
    modules,
    limits: { ...plan.limits, ...assignment.limits },
    added: assignment.add.filter((key) => !plan.modules.includes(key)),
    removed: assignment.remove.filter((key) => plan.modules.includes(key)),
    starts_at: assignment.starts_at,
    ends_at: assignment.ends_at,
    expired: false,
    expired_plan: null,
    unpaid_month: 0,
  };
}

/** The same, straight from what is stored: the base store's plan list and the seller's plan. */
export function accessFromMetadata(
  storedPlans: unknown,
  storedAssignment: unknown,
  now: Date = new Date(),
): StoreAccess {
  return resolveAccess(readPlans(storedPlans), readAssignment(storedAssignment), now);
}

export function hasModule(access: Pick<StoreAccess, "modules">, key: ModuleKey): boolean {
  return access.modules.includes(key);
}

/** Whether one more item fits under a limit, with the message to show when it does not. */
export function checkLimit(
  access: Pick<StoreAccess, "limits" | "plan">,
  key: LimitKey,
  current: number,
  adding = 1,
): { ok: true } | { ok: false; message: string } {
  const limit = access.limits[key];
  if (limit === null || current + adding <= limit) return { ok: true };
  const what =
    key === "products"
      ? `${limit} productos`
      : key === "images_per_product"
        ? `${limit} fotos por producto`
        : `${limit} usuarios en el equipo`;
  return {
    ok: false,
    message: `Tu plan ${access.plan.name} permite hasta ${what}. Para ampliarlo, habla con AgeStyles.`,
  };
}

/** «5 USD al mes» or «Sin precio». */
export function planPriceLabel(plan: Pick<Plan, "price_usd">): string {
  if (plan.price_usd === null) return "Sin precio";
  if (plan.price_usd === 0) return "Gratis";
  return `${plan.price_usd.toLocaleString("es-ES", { maximumFractionDigits: 2 })} USD al mes`;
}

/** «Sin límite» or the number. */
export function limitLabel(value: number | null): string {
  return value === null ? "Sin límite" : value.toLocaleString("es-ES");
}

/* Hiding products after the plan runs out ------------------------------------------------- */

/**
 * How many of the products above the limit are hidden in each month without paying (approved
 * 4 dic 2026): none in the first month (only a notice), half in the second, all from the third.
 */
export function hiddenCount(excess: number, unpaid: number): number {
  if (excess <= 0 || unpaid <= 1) return 0;
  return unpaid === 2 ? Math.ceil(excess / 2) : excess;
}

export type VisibilityCandidate = {
  id: string;
  /** Times buyers opened it (AG-59); the least seen are hidden first. */
  views: number;
  /** The store asked to keep it visible. */
  keep: boolean;
  created_at: string;
};

/**
 * Which products to hide now. Candidates are the store's own products that buyers could see
 * (including those already hidden by the plan). Kept ones go last, then the most viewed, then
 * the newest; the hidden ones are taken from the end of that order.
 */
export function productsToHide(
  candidates: readonly VisibilityCandidate[],
  limit: number | null,
  unpaid: number,
): string[] {
  if (limit === null) return [];
  const count = hiddenCount(candidates.length - limit, unpaid);
  if (!count) return [];
  const ordered = [...candidates].sort(
    (a, b) =>
      Number(b.keep) - Number(a.keep) ||
      b.views - a.views ||
      b.created_at.localeCompare(a.created_at) ||
      a.id.localeCompare(b.id),
  );
  return ordered.slice(ordered.length - count).map((product) => product.id);
}

/* Paying for a plan ------------------------------------------------------------------------ */

export const PERIODS = ["monthly", "annual"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<Period, string> = { monthly: "Mensual", annual: "Anual" };
/** Months a payment adds, and months charged (the annual one has two free). */
export const PERIOD_MONTHS: Record<Period, number> = { monthly: 1, annual: 12 };
const PERIOD_CHARGED: Record<Period, number> = { monthly: 1, annual: 10 };

export const PAY_CURRENCIES = ["usd", "cup"] as const;
export type PayCurrency = (typeof PAY_CURRENCIES)[number];

/** Plans agreed one by one: only the administration gives them, a store cannot pay them alone. */
export const CUSTOM_PLAN_IDS = ["empresa"];

/** Plans a store can pay for: assignable, with a price, not the free, trial or custom ones. */
export function payablePlans(plans: readonly Plan[]): Plan[] {
  return plans.filter(
    (plan) =>
      !plan.archived &&
      plan.price_usd !== null &&
      plan.price_usd > 0 &&
      plan.id !== FALLBACK_PLAN_ID &&
      plan.id !== TRIAL_PLAN_ID &&
      !CUSTOM_PLAN_IDS.includes(plan.id),
  );
}

/** What a period of a plan costs: USD, and CUP at the given rate rounded up to whole pesos. */
export function planCharge(
  plan: Pick<Plan, "price_usd">,
  period: Period,
  cupRate: number | null,
): { usd: number; cup: number | null } {
  const usd = Math.round((plan.price_usd ?? 0) * PERIOD_CHARGED[period] * 100) / 100;
  return { usd, cup: cupRate && cupRate > 0 ? Math.ceil(usd * cupRate) : null };
}

export type PlanPayment = {
  id: string;
  plan_id: string;
  period: Period;
  currency: PayCurrency;
  /** In the payment currency, fixed when the store reported it. */
  amount: number;
  /** CUP per USD used for a CUP payment. */
  rate: number | null;
  reference: string;
  note: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  created_at: string;
  decided_at: string | null;
  /** How it was paid, when the administration recorded it (AG-253). */
  method?: PaymentMethod;
  /** The plan's name when it was decided, in case the plan is deleted later. */
  plan_name?: string;
};
export const PAYMENT_METHODS = ["cash", "transfer", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  other: "Otro",
};

export const PAYMENT_STATUS_LABEL: Record<PlanPayment["status"], string> = {
  pending: "Por revisar",
  approved: "Aprobado",
  rejected: "Rechazado",
};

/** Reads «Ya pagué» from a store. Throws `PlanError` with a message to show as is. */
export function parsePaymentReport(
  body: unknown,
  plans: readonly Plan[],
  cupRate: number | null,
  now: Date,
  id: string,
  method?: PaymentMethod,
): PlanPayment {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const plan = payablePlans(plans).find((candidate) => candidate.id === raw.plan_id);
  if (!plan) throw new PlanError("Elige el plan que pagaste.");
  const period = raw.period as Period;
  if (!PERIODS.includes(period)) throw new PlanError("Elige si pagaste un mes o un año.");
  const currency = raw.currency as PayCurrency;
  if (!PAY_CURRENCIES.includes(currency)) throw new PlanError("Elige si pagaste en USD o en CUP.");
  const charge = planCharge(plan, period, cupRate);
  if (currency === "cup" && charge.cup === null) {
    throw new PlanError(
      "Ahora no hay tasa de cambio para pagar en CUP. Paga en USD o inténtalo luego.",
    );
  }
  // Money in hand has no reference; everything else must be found later in an account.
  const cash = method === "cash";
  const reference = text(raw.reference, "La referencia del pago", 80, !cash);
  if (reference.length < 3 && !(cash && !reference))
    throw new PlanError("Escribe la referencia o el número de la transferencia.");
  return {
    id,
    plan_id: plan.id,
    period,
    currency,
    amount: currency === "usd" ? charge.usd : charge.cup!,
    rate: currency === "cup" ? cupRate : null,
    reference,
    note: text(raw.note, "La nota", 240, false),
    status: "pending",
    reason: null,
    created_at: now.toISOString(),
    decided_at: null,
  };
}

/** A payment the administration received by itself (AG-253). */
export function parseRegisteredPayment(
  body: unknown,
  plans: readonly Plan[],
  cupRate: number | null,
  now: Date,
): PlanPayment {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const attempt = typeof raw.request_id === "string" ? raw.request_id : "";
  if (!/^[A-Za-z0-9-]{8,60}$/.test(attempt))
    throw new PlanError("Vuelve a abrir el cobro y regístralo de nuevo.");
  const method = raw.method as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) throw new PlanError("Elige cómo pagó la tienda.");
  return {
    ...parsePaymentReport(body, plans, cupRate, now, `ppay_${attempt}`, method),
    method,
  };
}

/** Out of the list. The trial and the plan of who does not pay are part of how plans work. */
export function removePlan(plans: readonly Plan[], id: unknown, used: ReadonlySet<string>): Plan[] {
  const plan = plans.find((item) => item.id === id);
  if (!plan) throw new PlanError("Ese plan ya no existe.");
  if (plan.id === FALLBACK_PLAN_ID || plan.id === TRIAL_PLAN_ID)
    throw new PlanError(`«${plan.name}» no se puede eliminar: lo usa el propio sistema de planes.`);
  if (used.has(plan.id))
    throw new PlanError(
      `«${plan.name}» lo tiene alguna tienda. Cámbiales el plan o archívalo para no asignarlo más.`,
    );
  return plans.filter((item) => item !== plan);
}

export function readPayments(value: unknown): PlanPayment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is PlanPayment =>
      !!item &&
      typeof item === "object" &&
      typeof (item as PlanPayment).id === "string" &&
      typeof (item as PlanPayment).plan_id === "string" &&
      ["pending", "approved", "rejected"].includes((item as PlanPayment).status),
  );
}

/** Adds calendar months, keeping the day when it exists (31 ene + 1 → 28/29 feb). */
export function addMonths(iso: string, months: number): string {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString();
}

/**
 * The store's plan after an approved payment of `months`. Paying the same plan before it runs
 * out adds to its end; anything else starts today (a new plan drops the old plan's extras).
 */
export function extendAssignment(
  current: PlanAssignment | null,
  planId: string,
  months: number,
  now: Date,
): PlanAssignment {
  const running =
    current && current.plan_id === planId && current.ends_at && new Date(current.ends_at) > now;
  const from = running ? current!.ends_at! : now.toISOString();
  return {
    plan_id: planId,
    add: running ? current!.add : [],
    remove: running ? current!.remove : [],
    limits: running ? current!.limits : {},
    starts_at: running ? current!.starts_at : now.toISOString(),
    ends_at: addMonths(from, months),
    note: current?.note ?? "",
    updated_at: now.toISOString(),
  };
}

/** The trial a new store starts with. */
export function trialAssignment(now: Date): PlanAssignment {
  return {
    plan_id: TRIAL_PLAN_ID,
    add: [],
    remove: [],
    limits: {},
    starts_at: now.toISOString(),
    ends_at: new Date(now.getTime() + TRIAL_DAYS * DAY).toISOString(),
    note: "Prueba al darse de alta.",
    updated_at: now.toISOString(),
  };
}

/* Notices ---------------------------------------------------------------------------------- */

export type PlanNotice = "expires_soon" | "expired" | "hiding_half" | "hiding_all";

/** The notice a store should get now, if any; `key` is sent once per plan end. */
export function planNotice(
  access: Pick<StoreAccess, "unrestricted" | "expired" | "unpaid_month" | "ends_at">,
  now: Date,
): { notice: PlanNotice; key: string } | null {
  if (access.unrestricted || !access.ends_at) return null;
  const end = access.ends_at;
  if (!access.expired) {
    const left = new Date(end).getTime() - now.getTime();
    return left <= 7 * DAY ? { notice: "expires_soon", key: `expires_soon:${end}` } : null;
  }
  const notice: PlanNotice =
    access.unpaid_month === 1
      ? "expired"
      : access.unpaid_month === 2
        ? "hiding_half"
        : "hiding_all";
  return { notice, key: `${notice}:${end}` };
}
