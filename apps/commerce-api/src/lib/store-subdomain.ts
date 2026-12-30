import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type { SubdomainRecord } from "@agestyles/domain/store-subdomain" with {
  "resolution-mode": "import",
};

/**
 * AG-80: a store's own web address. The store requests a name, the administration checks it is
 * free and approves or rejects it; the record lives in the seller's metadata
 * (`agestyles_subdomain`). Metadata has no uniqueness constraint, so freedom is checked against
 * every store's request when asking and again when approving. Nothing is served from the name
 * until the platform's DNS is ready: this only reserves it.
 */
const KEY = "agestyles_subdomain";
const SCAN_LIMIT = 2000;

type Rules = {
  normalizeSubdomain(raw: unknown): string;
  readSubdomain(stored: unknown): SubdomainRecord | null;
  canRequestSubdomain(current: SubdomainRecord | null): boolean;
  parseSubdomainDecision(
    body: unknown,
  ): { decision: "approve"; reason: null } | { decision: "reject"; reason: string };
  subdomainConflicts(
    name: string,
    sellerId: string,
    others: { seller_id: string; record: SubdomainRecord | null }[],
  ): string[];
  subdomainHost(name: string, domain: string | null | undefined): string | null;
  subdomainStatusLabel(status: unknown): string;
  SubdomainError: new (message?: string) => Error;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/store-subdomain") as unknown as Promise<Rules>);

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

/** Turns a domain validation error into a 400 with its Spanish message. */
async function invalid<T>(action: () => T | Promise<T>): Promise<T> {
  const { SubdomainError } = await loadRules();
  try {
    return await action();
  } catch (error) {
    if (error instanceof SubdomainError) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    }
    throw error;
  }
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

async function allRequests(scope: Scope) {
  const { readSubdomain } = await loadRules();
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "handle", "status", "metadata"],
    pagination: { take: SCAN_LIMIT },
  });
  return data.map((seller) => ({
    seller_id: String(seller.id),
    name: String(seller.name ?? ""),
    handle: (seller.handle as string | null | undefined) ?? null,
    status: String(seller.status ?? ""),
    record: readSubdomain(seller.metadata?.[KEY]),
  }));
}

async function write(scope: Scope, seller: Row, record: SubdomainRecord) {
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: seller.id },
      update: { metadata: { ...(seller.metadata ?? {}), [KEY]: record } },
    },
  });
}

/** The store's own request (or none) and the address it would get, for its team. */
export async function readStoreSubdomain(scope: Scope, sellerId: string, domain: string | null) {
  const { readSubdomain, subdomainHost, subdomainStatusLabel, canRequestSubdomain } =
    await loadRules();
  const seller = await findSeller(scope, sellerId);
  const record = readSubdomain(seller.metadata?.[KEY]);
  return {
    subdomain: record
      ? {
          ...record,
          label: subdomainStatusLabel(record.status),
          host: subdomainHost(record.requested, domain),
        }
      : null,
    can_request: canRequestSubdomain(record),
  };
}

/** A store asks for a name. Free names only: another store's pending or approved one is taken. */
export async function requestSubdomain(scope: Scope, sellerId: string, rawName: unknown) {
  const { normalizeSubdomain, readSubdomain, canRequestSubdomain, subdomainConflicts } =
    await loadRules();
  const name = await invalid(() => normalizeSubdomain(rawName));
  const seller = await findSeller(scope, sellerId);
  if (!canRequestSubdomain(readSubdomain(seller.metadata?.[KEY]))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Tu dirección ya está aprobada. Para cambiarla, escribe a la administración.",
    );
  }
  const taken = subdomainConflicts(name, sellerId, await allRequests(scope));
  if (taken.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Ese nombre ya está en uso o lo pidió otro negocio. Prueba con otro.",
    );
  }
  await write(scope, seller, {
    requested: name,
    status: "pending",
    reason: null,
    requested_at: new Date().toISOString(),
    decided_at: null,
  });
  return name;
}

/** For the administration: every request, with whether its name is still free to approve. */
export async function listSubdomainRequests(scope: Scope, domain: string | null) {
  const { subdomainConflicts, subdomainHost, subdomainStatusLabel } = await loadRules();
  const all = await allRequests(scope);
  const requests = all
    .filter((row) => row.record)
    .map((row) => {
      const record = row.record!;
      const clashes = subdomainConflicts(record.requested, row.seller_id, all);
      return {
        seller_id: row.seller_id,
        store: row.name,
        handle: row.handle,
        requested: record.requested,
        status: record.status,
        label: subdomainStatusLabel(record.status),
        reason: record.reason,
        requested_at: record.requested_at,
        decided_at: record.decided_at,
        host: subdomainHost(record.requested, domain),
        free: clashes.length === 0,
        clashes_with: clashes.map((id) => all.find((other) => other.seller_id === id)?.name ?? id),
      };
    })
    .sort((a, b) => {
      const order = (status: string) => (status === "pending" ? 0 : status === "approved" ? 1 : 2);
      return order(a.status) - order(b.status) || b.requested_at.localeCompare(a.requested_at);
    });
  return { requests, domain };
}

/** The administration approves (only if the name is still free) or rejects with a reason. */
export async function decideSubdomain(
  scope: Scope,
  sellerId: string,
  body: unknown,
): Promise<{ name: string; approved: boolean; reason: string | null }> {
  const { parseSubdomainDecision, readSubdomain, subdomainConflicts } = await loadRules();
  const decision = await invalid(() => parseSubdomainDecision(body));
  const seller = await findSeller(scope, sellerId);
  const record = readSubdomain(seller.metadata?.[KEY]);
  if (!record) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esta tienda no ha pedido una dirección.");
  }
  if (decision.decision === "approve") {
    if (subdomainConflicts(record.requested, sellerId, await allRequests(scope)).length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Otro negocio tiene este nombre pedido o aprobado. Recházalo o resuelve el conflicto.",
      );
    }
  }
  await write(scope, seller, {
    ...record,
    status: decision.decision === "approve" ? "approved" : "rejected",
    reason: decision.reason,
    decided_at: new Date().toISOString(),
  });
  return {
    name: record.requested,
    approved: decision.decision === "approve",
    reason: decision.reason ?? null,
  };
}

/**
 * AG-125: the open store whose APPROVED name is `name`, for Catálogo's routing by host. Pending,
 * rejected and closed stores answer null, so a reserved name never shows a page. Cached briefly:
 * a page view must not scan every seller.
 */
let resolved: { at: number; byName: Map<string, string> } | null = null;
export async function resolveApprovedSubdomain(scope: Scope, name: string) {
  if (!resolved || Date.now() - resolved.at > 60_000) {
    const byName = new Map<string, string>();
    for (const row of await allRequests(scope)) {
      if (row.status === "open" && row.handle && row.record?.status === "approved") {
        byName.set(row.record.requested, row.handle);
      }
    }
    resolved = { at: Date.now(), byName };
  }
  return resolved.byName.get(name) ?? null;
}
