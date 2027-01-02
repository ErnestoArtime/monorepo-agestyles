/** AG359 lab protocol only. Stateless canonical selection revision, no shared/private cache. */
import { createHash } from "node:crypto";
import {
  INVENTORY_PAGE_LIMIT,
  inventoryDimensions,
  InventoryProjectionError,
  type InventoryPageQuery,
  type InventoryFilters,
} from "./inventory-page-rules";
import type { StockContext } from "./inventory-sql-stock";
type Row = Record<string, unknown>;
const right = (v: unknown) => v === "view" || v === "edit" || v === "manage";
const obj = (v: unknown): Row | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : undefined;
export class InventoryLabError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 503;
  readonly code: string;
  constructor(status: 400 | 401 | 403 | 404 | 409 | 503, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
export function inventoryLabEnabled(env: Record<string, string | undefined>) {
  if (
    env.AGESTYLES_CI_DISPOSABLE !== "true" ||
    env.AGESTYLES_INVENTORY_PAGE_LAB !== "true" ||
    env.EXPO_PUBLIC_MEDUSA_URL !== "http://127.0.0.1:19081"
  )
    return false;
  try {
    const url = new URL(env.DATABASE_URL ?? "");
    return (
      url.protocol === "postgres:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "15472" &&
      url.pathname === "/agestyles_mercur_lab"
    );
  } catch {
    return false;
  }
}
export type InventoryLabRequest = {
  query: InventoryPageQuery;
  mode: "full" | "stock-only";
  operation: "page" | "export";
  activity: boolean;
  asOf?: number;
  revision?: string;
};
export function parseInventoryLabRequest(raw: unknown, now = Date.now()): InventoryLabRequest {
  const v = obj(raw);
  if (
    !v ||
    Object.keys(v).some(
      (k) =>
        ![
          "q",
          "filters",
          "stock",
          "facet",
          "breakdown",
          "offset",
          "limit",
          "priceMode",
          "operation",
          "activity",
          "asOf",
          "revision",
        ].includes(k),
    )
  )
    throw new InventoryLabError(400, "invalid-query");
  const query: InventoryPageQuery = {
    q: typeof v.q === "string" ? v.q : "",
    filters: {},
    stock: (v.stock ?? "all") as InventoryPageQuery["stock"],
    facet: (v.facet ?? "kind") as InventoryPageQuery["facet"],
    breakdown: (v.breakdown ?? "kind") as InventoryPageQuery["breakdown"],
    offset: (v.offset ?? 0) as number,
    limit: (v.limit ?? INVENTORY_PAGE_LIMIT) as number,
  };
  if (
    (v.q !== undefined && typeof v.q !== "string") ||
    query.q.length > 120 ||
    !["all", "empty", "low", "available", "unknown"].includes(query.stock) ||
    !inventoryDimensions.includes(query.facet) ||
    !inventoryDimensions.includes(query.breakdown) ||
    !Number.isSafeInteger(query.offset) ||
    query.offset < 0 ||
    !Number.isSafeInteger(query.limit) ||
    query.limit < 1 ||
    query.limit > INVENTORY_PAGE_LIMIT
  )
    throw new InventoryLabError(400, "invalid-query");
  const filters = v.filters === undefined ? {} : obj(v.filters);
  if (!filters) throw new InventoryLabError(400, "invalid-query");
  for (const [key, value] of Object.entries(filters)) {
    if (
      (!inventoryDimensions.includes(key as (typeof inventoryDimensions)[number]) &&
        key !== "min" &&
        key !== "max") ||
      typeof value !== "string" ||
      value.length > 160
    )
      throw new InventoryLabError(400, "invalid-query");
    if (
      (key === "min" || key === "max") &&
      value.trim() &&
      !Number.isFinite(Number(value.replace(",", ".")))
    )
      throw new InventoryLabError(400, "invalid-query");
    if (value !== "") query.filters[key as keyof InventoryFilters] = value;
  }
  const mode = v.priceMode,
    operation = v.operation ?? "page",
    activity = v.activity ?? false;
  if (
    (mode !== "full" && mode !== "stock-only") ||
    (operation !== "page" && operation !== "export") ||
    typeof activity !== "boolean"
  )
    throw new InventoryLabError(400, "invalid-query");
  if (mode === "stock-only" && (query.filters.min?.trim() || query.filters.max?.trim()))
    throw new InventoryLabError(403, "price-filter-unavailable");
  const revision = v.revision;
  if (
    revision !== undefined &&
    (typeof revision !== "string" || !/^inv1:[0-9a-f]{64}$/.test(revision))
  )
    throw new InventoryLabError(400, "invalid-revision");
  if ((query.offset > 0 || operation === "export") && typeof revision !== "string")
    throw new InventoryLabError(400, "revision-required");
  if (operation === "export" && query.offset !== 0)
    throw new InventoryLabError(400, "invalid-query");
  let asOf: number | undefined;
  if (activity) {
    if (revision === undefined) {
      if (v.asOf !== undefined) throw new InventoryLabError(400, "new-activity-clock");
      asOf = now;
    } else {
      if (
        typeof v.asOf !== "number" ||
        !Number.isSafeInteger(v.asOf) ||
        v.asOf > now ||
        now - v.asOf > 15 * 60_000
      )
        throw new InventoryLabError(409, "stale-revision");
      asOf = v.asOf;
    }
  } else if (v.asOf !== undefined) throw new InventoryLabError(400, "invalid-clock");
  return { query, mode, operation, activity, asOf, revision: revision as string | undefined };
}
export function authorizeInventoryLab(
  ctx: StockContext,
  request: InventoryLabRequest,
): StockContext {
  if (ctx.actorType !== "member" || !ctx.actorId || !ctx.sellerId || !ctx.sellerMemberId)
    throw new InventoryLabError(401, "unauthorized");
  if (ctx.permissionsEnforced !== true || !right(ctx.permissions?.inventory_items))
    throw new InventoryLabError(403, "forbidden");
  if (request.mode === "full" && !right(ctx.permissions?.offers))
    throw new InventoryLabError(403, "price-access-required");
  return request.mode === "stock-only"
    ? { ...ctx, permissions: { ...ctx.permissions, offers: undefined } }
    : ctx;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value as Row)
        .sort()
        .map((key) => [key, canonical((value as Row)[key])]),
    );
  return value;
}
export function inventoryRevisionKey(ctx: StockContext, request: InventoryLabRequest) {
  // offset/operation intentionally excluded, limit and all selection parameters fixed.
  const { offset, ...selection } = request.query;
  void offset;
  return JSON.stringify(
    canonical({
      version: 1,
      actor: ctx.actorId,
      seller: ctx.sellerId,
      membership: ctx.sellerMemberId,
      rights: {
        inventory: ctx.permissions?.inventory_items,
        products: ctx.permissions?.products,
        offers: ctx.permissions?.offers,
      },
      mode: request.mode,
      asOf: request.asOf ?? null,
      selection,
    }),
  );
}
export function inventorySourceRevision(wire: unknown, key: string) {
  const raw = obj(wire);
  if (!raw || raw.format !== "tuple-v1") throw new InventoryProjectionError("invalid-source");
  const hash = createHash("sha256").update(key).update("\0");
  // Pre-encode each tuple once; deterministic top-level row order, nested fact order preserved.
  for (const name of Object.keys(raw).sort()) {
    const value = raw[name];
    hash.update(JSON.stringify(name)).update("\0");
    if (Array.isArray(value)) {
      hash.update("array\0");
      for (const row of value.map((v) => JSON.stringify(canonical(v))).sort())
        hash.update(row).update("\0");
    } else hash.update(JSON.stringify(canonical(value))).update("\0");
  }
  return "inv1:" + hash.digest("hex");
}
export function assertInventoryRevision(expected: string | undefined, actual: string) {
  if (expected !== undefined && expected !== actual)
    throw new InventoryLabError(409, "stale-revision");
}
export function inventoryPriceProvenance(
  ctx: StockContext,
  mode: InventoryLabRequest["mode"],
  complete: boolean,
) {
  return mode === "full"
    ? complete
      ? "verified"
      : "unavailable"
    : right(ctx.permissions?.offers)
      ? "not-requested"
      : "not-authorized";
}
