import { Modules } from "@medusajs/framework/utils";
import type { CatalogPimService } from "@agestyles/catalog-pim" with {
  "resolution-mode": "import",
};
import type {
  CatalogField,
  CatalogSpecificationFacet,
  CatalogSpecificationFilters,
} from "@agestyles/domain/catalog-pim" with { "resolution-mode": "import" };

/**
 * Filters by characteristic in Tienda's catalog (AG-124).
 *
 * The values live on the product (`metadata.catalog_specifications`, validated against the
 * family version in `metadata.catalog_family_version_id` by the vendor route), so this reads
 * only the products of the current, already filtered, public catalog. The facets come from the
 * most common published version among them; draft versions never reach the public surface.
 */

type Rules = {
  buildSpecificationFacets(
    fields: CatalogField[],
    products: Array<{ specifications: Record<string, string> | null }>,
    filters?: CatalogSpecificationFilters,
  ): CatalogSpecificationFacet[];
  matchesSpecificationFilters(
    specifications: Record<string, string> | null,
    filters: CatalogSpecificationFilters,
  ): boolean;
  parseSpecificationFilters(raw: unknown): CatalogSpecificationFilters;
};
let rules: Promise<Rules> | undefined;
/** `@agestyles/domain` is ESM and this app compiles to CommonJS. */
export const loadSpecificationRules = () =>
  (rules ??= import("@agestyles/domain/catalog-pim") as unknown as Promise<Rules>);

type Scope = { resolve(name: string): unknown };
type ProductService = {
  listProducts(
    filters: Record<string, unknown>,
    config?: Record<string, unknown>,
  ): Promise<{ id: string; metadata: Record<string, unknown> | null }[]>;
};
type Entry = { at: number; version: string | null; specifications: Record<string, string> | null };

const TTL_MS = 60_000;
const BATCH = 200;
const MAX_ENTRIES = 20_000;
const entries = new Map<string, Entry>();
const versions = new Map<string, { at: number; fields: CatalogField[] | null }>();

function readEntry(metadata: Record<string, unknown> | null): Omit<Entry, "at"> {
  const version = metadata?.catalog_family_version_id;
  const raw = metadata?.catalog_specifications;
  const specifications =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? Object.fromEntries(
          Object.entries(raw as Record<string, unknown>).filter(
            (entry): entry is [string, string] =>
              typeof entry[1] === "string" && Boolean(entry[1].trim()),
          ),
        )
      : null;
  return {
    version: typeof version === "string" && version.trim() ? version.trim() : null,
    specifications: specifications && Object.keys(specifications).length ? specifications : null,
  };
}

async function specificationsOf(scope: Scope, ids: string[]) {
  const now = Date.now();
  const missing = ids.filter((id) => {
    const hit = entries.get(id);
    return !hit || now - hit.at >= TTL_MS;
  });
  if (missing.length) {
    if (entries.size > MAX_ENTRIES) entries.clear();
    const products = scope.resolve(Modules.PRODUCT) as unknown as ProductService;
    const read = new Map<string, Record<string, unknown> | null>();
    for (let start = 0; start < missing.length; start += BATCH) {
      const records = await products.listProducts(
        { id: missing.slice(start, start + BATCH), status: "published" },
        { select: ["id", "metadata"], take: BATCH },
      );
      for (const record of records) read.set(record.id, record.metadata);
    }
    // A product the module did not return has no readable specifications.
    for (const id of missing) entries.set(id, { at: now, ...readEntry(read.get(id) ?? null) });
  }
  return new Map(ids.map((id) => [id, entries.get(id)!]));
}

async function publishedFields(scope: Scope, versionId: string) {
  const hit = versions.get(versionId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.fields;
  const pim = scope.resolve("agestylesCatalogPim") as CatalogPimService;
  const version = await pim.getVersionById(versionId).catch(() => null);
  const fields = version && version.status !== "draft" ? version.fields : null;
  versions.set(versionId, { at: Date.now(), fields });
  return fields;
}

/**
 * Facets for the given cards and, when filters are chosen, the ids that match them.
 * `enabled` is false outside a category: families belong to categories, and mixing every
 * family of the catalog in one filter list would not help anyone.
 */
export async function specificationFacets(
  scope: Scope,
  productIds: string[],
  filters: CatalogSpecificationFilters,
  enabled: boolean,
): Promise<{ facets: CatalogSpecificationFacet[]; matchingIds: Set<string> | null }> {
  const active = Object.keys(filters).length > 0;
  if ((!enabled && !active) || !productIds.length) {
    return { facets: [], matchingIds: active ? new Set() : null };
  }
  const { buildSpecificationFacets, matchesSpecificationFilters } = await loadSpecificationRules();
  const byId = await specificationsOf(scope, productIds);

  const matchingIds = active
    ? new Set(
        productIds.filter((id) =>
          matchesSpecificationFilters(byId.get(id)?.specifications ?? null, filters),
        ),
      )
    : null;
  if (!enabled) return { facets: [], matchingIds };

  const counts = new Map<string, number>();
  for (const entry of byId.values())
    if (entry.version && entry.specifications)
      counts.set(entry.version, (counts.get(entry.version) ?? 0) + 1);
  const versionId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const fields = versionId ? await publishedFields(scope, versionId) : null;
  if (!fields) return { facets: [], matchingIds };

  const products = [...byId.values()]
    .filter((entry) => entry.version === versionId)
    .map((entry) => ({ specifications: entry.specifications }));
  return { facets: buildSpecificationFacets(fields, products, filters), matchingIds };
}
