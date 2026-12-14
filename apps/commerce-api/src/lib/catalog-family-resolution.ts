import { MedusaError } from "@medusajs/framework/utils";
import type { CatalogPimService } from "@agestyles/catalog-pim" with {
  "resolution-mode": "import",
};
import type { CatalogField, CatalogSpecificationValues } from "@agestyles/domain/catalog-pim" with {
  "resolution-mode": "import",
};
import { categoryTree } from "./category-requests";

/**
 * Which family version applies to a product (AG-28, AG-124): the one already saved on the
 * product, else the published version of the family of its category or of the nearest
 * ancestor. Shared by the vendor specifications route and product creation.
 */

type Scope = Parameters<typeof categoryTree>[0];

type Rules = {
  validateCatalogSpecifications(
    fields: CatalogField[],
    values: CatalogSpecificationValues,
  ): Record<string, string>;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/catalog-pim") as unknown as Promise<Rules>);

export function catalogPim(scope: Scope) {
  return scope.resolve("agestylesCatalogPim") as CatalogPimService;
}

export async function resolveFamilyVersion(
  scope: Scope,
  metadata: Record<string, unknown> | null,
  categoryIds: string[],
) {
  const pim = catalogPim(scope);
  const saved = metadata?.catalog_family_version_id;
  if (typeof saved === "string") {
    const version = await pim.getVersionById(saved);
    if (version) return version;
  }
  const families = await pim.listFamilies();
  const byCategory = new Map(families.filter((f) => f.is_active).map((f) => [f.category_id, f]));
  if (!byCategory.size) return null;
  const parents = new Map(
    (await categoryTree(scope)).map((category) => [category.id, category.parent_category_id]),
  );
  for (const start of categoryIds) {
    for (let id: string | null | undefined = start, depth = 0; id && depth < 8; depth += 1) {
      const family = byCategory.get(id);
      if (family) {
        const version = await pim.getPublishedVersion(family.id);
        if (version) return version;
      }
      id = parents.get(id);
    }
  }
  return null;
}

/** Validates values against the version's frozen fields; errors become a 400 in Spanish. */
export async function validateSpecifications(fields: CatalogField[], values: unknown) {
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Faltan las características.");
  }
  try {
    const { validateCatalogSpecifications } = await loadRules();
    return validateCatalogSpecifications(fields, values as CatalogSpecificationValues);
  } catch (error) {
    const reason = (error as { reason?: string }).reason;
    const key = (error as { key?: string }).key;
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      reason === "required"
        ? `Falta la característica obligatoria «${key}».`
        : key
          ? `Revisa el valor de «${key}».`
          : "Características no válidas.",
    );
  }
}
