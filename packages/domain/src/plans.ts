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
 * The plans Ernesto approved on 4 dic 2026 (AG-82), as the starting data the administration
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
    description: "Para vender cada día: entrega propia, cupones, diseño, Excel y análisis.",
    price_usd: 3,
    modules: [
      "delivery",
      "whatsapp_catalog",
      "coupons",
      "referrals",
      "store_design",
      "analytics",
      "catalog_import",
    ],
    limits: { products: 300, images_per_product: 4, members: 2 },
  },
  {
    id: "negocio",
    name: "Negocio",
    description: "Para crecer: dirección propia, punto de venta, agentes de venta e IA.",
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
      "ai_studio",
      "catalog_import",
    ],
    limits: { products: 300, images_per_product: 4, members: 2 },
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

function optionalDate(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new PlanError(`${label} no es una fecha válida.`);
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
  const endsAt = optionalDate(raw.ends_at, "La fecha de fin");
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
};

/** The modules and limits a store has right now. */
export function resolveAccess(
  plans: readonly Plan[],
  assignment: PlanAssignment | null,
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
  };
}

/** The same, straight from what is stored: the base store's plan list and the seller's plan. */
export function accessFromMetadata(storedPlans: unknown, storedAssignment: unknown): StoreAccess {
  return resolveAccess(readPlans(storedPlans), readAssignment(storedAssignment));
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
