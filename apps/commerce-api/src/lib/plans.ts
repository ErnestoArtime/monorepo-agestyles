import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateStoresWorkflow } from "@medusajs/medusa/core-flows";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type {
  LimitKey,
  ModuleKey,
  Plan,
  PlanAssignment,
  StoreAccess,
} from "@agestyles/domain/plans" with { "resolution-mode": "import" };

/**
 * AG-82: plans and modules on the server. The plan list lives in the base store's metadata
 * (`agestyles_plans`) so the administration edits it without a deploy; each store's plan, extra
 * or removed modules and limit changes live in its seller metadata (`agestyles_plan`). The rules
 * are the shared ones in `@agestyles/domain/plans`. This is where the plan is enforced: a module
 * the store does not have answers 403 whatever the app shows, and limits are checked when adding.
 */
const PLANS_KEY = "agestyles_plans";
const ASSIGNMENT_KEY = "agestyles_plan";
const SCAN_LIMIT = 2000;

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
/** Marks a product the plan hid, so only those come back when the store pays. */
export const HIDDEN_FLAG = "agestyles_hidden_by_plan";
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

/** Domain validation errors become a 400 with their Spanish message. */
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

export async function readPlanList(scope: Scope): Promise<Plan[]> {
  const { readPlans } = await loadRules();
  return readPlans((await baseStore(scope)).metadata?.[PLANS_KEY]);
}

/** Creates or updates one plan (the administration). */
export async function savePlan(scope: Scope, body: unknown): Promise<Plan[]> {
  const store = await baseStore(scope);
  const { readPlans } = await loadRules();
  const current = readPlans(store.metadata?.[PLANS_KEY]);
  const plans = await validated(({ parsePlan, upsertPlan }) =>
    upsertPlan(current, parsePlan(body)),
  );
  await updateStoresWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: store.id },
      update: { metadata: { ...(store.metadata ?? {}), [PLANS_KEY]: plans } },
    },
  });
  return plans;
}

/** Deletes a plan no store has (AG-253); one in use is archived instead. */
export async function deletePlan(scope: Scope, id: unknown): Promise<void> {
  await scope.resolve(Modules.LOCKING).execute(
    "agestyles-plans",
    async () => {
      const [store, { data: sellers }, { readPlans, readAssignment, readPayments }] =
        await Promise.all([
          baseStore(scope),
          graphOf(scope).graph({
            entity: "seller",
            fields: ["metadata"],
            pagination: { take: SCAN_LIMIT },
          }),
          loadRules(),
        ]);
      // A payment waiting for a decision still needs its plan.
      const used = new Set(
        sellers.flatMap(({ metadata }) => [
          readAssignment(metadata?.[ASSIGNMENT_KEY])?.plan_id ?? "",
          ...readPayments(metadata?.agestyles_plan_payments)
            .filter(({ status }) => status === "pending")
            .map(({ plan_id }) => plan_id),
        ]),
      );
      const plans = await validated(({ removePlan }) =>
        removePlan(readPlans(store.metadata?.[PLANS_KEY]), id, used),
      );
      await updateStoresWorkflow(scope as MedusaContainer).run({
        input: {
          selector: { id: store.id },
          update: { metadata: { ...(store.metadata ?? {}), [PLANS_KEY]: plans } },
        },
      });
    },
    { timeout: 10 },
  );
}

/** What one store can use now. */
export async function readStoreAccess(scope: Scope, sellerId: string): Promise<StoreAccess> {
  const { readAssignment, resolveAccess } = await loadRules();
  const [plans, seller] = await Promise.all([readPlanList(scope), findSeller(scope, sellerId)]);
  return resolveAccess(plans, readAssignment(seller.metadata?.[ASSIGNMENT_KEY]));
}

/** Every store with its plan, for the administration. */
export async function listStorePlans(scope: Scope) {
  const { readAssignment, resolveAccess } = await loadRules();
  const plans = await readPlanList(scope);
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "handle", "status", "metadata"],
    pagination: { take: SCAN_LIMIT },
  });
  const stores = data
    .map((seller) => {
      const assignment = readAssignment(seller.metadata?.[ASSIGNMENT_KEY]);
      return {
        seller_id: String(seller.id),
        name: String(seller.name ?? ""),
        handle: (seller.handle as string | null | undefined) ?? null,
        status: String(seller.status ?? ""),
        assignment,
        access: resolveAccess(plans, assignment),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  return { plans, stores };
}

/** Gives a store a plan (with extras, removals and limits), or takes it off with `plan_id: null`. */
export async function assignPlan(scope: Scope, sellerId: string, body: unknown): Promise<void> {
  const seller = await findSeller(scope, sellerId);
  const raw = (body ?? {}) as { plan_id?: unknown };
  let value: PlanAssignment | null = null;
  if (raw.plan_id !== null && raw.plan_id !== "") {
    const plans = await readPlanList(scope);
    value = await validated(({ parseAssignment }) => parseAssignment(body, plans));
    value.updated_at = new Date().toISOString();
  }
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: seller.id },
      update: { metadata: { ...(seller.metadata ?? {}), [ASSIGNMENT_KEY]: value } },
    },
  });
}

/* Enforcement ----------------------------------------------------------------------------- */

type SellerRequest = MedusaRequest & { seller_context?: { seller_id?: string } };

function forbiddenModule(module: ModuleKey, label: string) {
  const error = new MedusaError(
    MedusaError.Types.FORBIDDEN,
    `«${label}» no está incluido en el plan de tu tienda. Para activarlo, habla con AgeStyles.`,
  );
  (error as MedusaError & { code?: string }).code = `plan_module_${module}`;
  return error;
}

/** Whether a store has a module, for public effects (its coupons, its look); never throws. */
export async function storeHasModule(scope: Scope, sellerId: string, module: ModuleKey) {
  const { hasModule } = await loadRules();
  return hasModule(await readStoreAccess(scope, sellerId), module);
}

/** Whether this store may use a module; throws the 403-style error when it may not. */
export async function requireModule(scope: Scope, sellerId: string, module: ModuleKey) {
  const { hasModule, moduleLabel } = await loadRules();
  if (!hasModule(await readStoreAccess(scope, sellerId), module)) {
    throw forbiddenModule(module, moduleLabel(module));
  }
}

/**
 * Middleware for `/vendor/agestyles/*`: the module of the path must be in the store's plan.
 * Runs after Mercur's vendor middleware, which authenticates the member and sets the selected
 * seller; if that context is missing it refuses instead of letting the request through.
 */
export async function planModuleGate(
  req: SellerRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    const { moduleForVendorRequest } = await loadRules();
    const module = moduleForVendorRequest(req.method ?? "GET", req.originalUrl ?? req.url ?? "");
    if (!module) return next();
    const sellerId = req.seller_context?.seller_id;
    if (!sellerId) {
      throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "A selected seller is required.");
    }
    await requireModule(req.scope, sellerId, module);
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Products this store created. Mercur 2.4.1 records ownership as the `PRODUCT_ADD` action of a
 * product change created by the seller (the same rule its vendor product list uses); the
 * `product_seller` link only restricts visibility and is empty for a store's own products.
 */
async function countProducts(scope: Scope, sellerId: string): Promise<number> {
  const { data } = await graphOf(scope).graph({
    entity: "product_change_action",
    fields: ["product_id"],
    filters: { action: "PRODUCT_ADD", product_change: { created_by: sellerId } },
  });
  const ids = [...new Set(data.map((row) => row.product_id).filter(Boolean))];
  if (!ids.length) return 0;
  // What was deleted (AG-249) keeps its changes, but no longer takes a place in the plan.
  const { data: products } = await graphOf(scope).graph({
    entity: "product",
    fields: ["id"],
    filters: { id: ids },
  });
  return products.length;
}

/** The team plus who was invited and can still accept: they skipped the limit on accepting. */
async function countMembers(scope: Scope, sellerId: string): Promise<number> {
  const [members, invites] = await Promise.all([
    graphOf(scope).graph({
      entity: "seller_member",
      fields: ["id", "metadata"],
      filters: { seller_id: sellerId },
    }),
    graphOf(scope).graph({
      entity: "member_invite",
      fields: ["id", "accepted", "expires_at"],
      filters: { seller_id: sellerId },
    }),
  ]);
  const waiting = invites.data.filter(
    ({ accepted, expires_at }) => !accepted && new Date(expires_at) > new Date(),
  );
  // An administrator of AgeStyles who manages the store takes no place of its team (AG-253).
  const team = members.data.filter(({ metadata }) => !metadata?.agestyles_managed);
  return team.length + waiting.length;
}

async function enforceLimit(scope: Scope, sellerId: string, key: LimitKey, current: number) {
  const { checkLimit } = await loadRules();
  const result = checkLimit(await readStoreAccess(scope, sellerId), key, current);
  if (!result.ok) throw new MedusaError(MedusaError.Types.FORBIDDEN, result.message);
}

/** Photos sent in a product create or update must fit the plan's photos per product. */
async function enforceImages(scope: Scope, sellerId: string, body: unknown) {
  const images = (body as { images?: unknown } | undefined)?.images;
  if (!Array.isArray(images)) return;
  const { checkLimit } = await loadRules();
  const result = checkLimit(
    await readStoreAccess(scope, sellerId),
    "images_per_product",
    0,
    images.length,
  );
  if (!result.ok) throw new MedusaError(MedusaError.Types.FORBIDDEN, result.message);
}

function selectedSeller(req: SellerRequest): string {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "A selected seller is required.");
  }
  return sellerId;
}

/** How many more products fit the store's plan; null without a limit. */
export async function productsLeft(scope: Scope, sellerId: string): Promise<number | null> {
  const { limits } = await readStoreAccess(scope, sellerId);
  if (limits.products === null) return null;
  return Math.max(0, limits.products - (await countProducts(scope, sellerId)));
}

/** One more product and its photos must fit the store's plan. */
export async function requireProductCreationWithinPlan(
  scope: Scope,
  sellerId: string,
  body: unknown,
) {
  await enforceLimit(scope, sellerId, "products", await countProducts(scope, sellerId));
  await enforceImages(scope, sellerId, body);
}

export async function productCreateLimit(
  req: SellerRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    await requireProductCreationWithinPlan(req.scope, selectedSeller(req), req.body);
    next();
  } catch (error) {
    next(error);
  }
}

/** A product the plan hid comes back when the store pays, not when it is published by hand. */
async function requireNotHidden(req: SellerRequest) {
  const body = req.body as { publish?: unknown; status?: unknown } | undefined;
  if (body?.publish !== true && body?.status !== "published") return;
  const { data } = await graphOf(req.scope).graph({
    entity: "product",
    fields: ["metadata"],
    filters: { id: req.params.id },
  });
  if (!data[0]?.metadata?.[HIDDEN_FLAG]) return;
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "Este producto está oculto porque tu plan terminó. Volverá a verse al renovarlo en Mi plan.",
  );
}

/** `POST /vendor/products/:id`: the photos of an edited product must fit the plan. */
export async function productUpdateLimit(
  req: SellerRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    await requireNotHidden(req);
    await enforceImages(req.scope, selectedSeller(req), req.body);
    next();
  } catch (error) {
    next(error);
  }
}

/** `POST /vendor/sellers/:id/members`: one more member must fit the plan. */
export async function memberLimit(
  req: SellerRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    const sellerId = selectedSeller(req);
    await enforceLimit(req.scope, sellerId, "members", await countMembers(req.scope, sellerId));
    next();
  } catch (error) {
    next(error);
  }
}
