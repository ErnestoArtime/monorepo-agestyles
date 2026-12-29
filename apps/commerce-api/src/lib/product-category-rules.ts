export type FamilyField = { key: string; type: string; options?: string[] };
type Version = { id: string; family_id: string; fields: FamilyField[] };

const fits = (field: FamilyField | undefined, value: unknown) => {
  if (!field || typeof value !== "string" || !value.trim()) return false;
  if (field.type === "number") return Number.isFinite(Number(value.replace(",", ".")));
  if (field.type === "boolean") return value === "true" || value === "false";
  if (field.type === "select") return !!field.options?.includes(value);
  // Several choices, and any type added later, are asked again instead of guessed.
  return field.type === "text";
};

/** What changes in the metadata of a product; empty when it stays in the same family. */
export function familyMetadata(
  metadata: Record<string, unknown> | null,
  version: Version | null,
): Record<string, unknown> {
  const saved = metadata?.catalog_family_id;
  if (version ? saved === version.family_id : !saved && !metadata?.catalog_specifications)
    return {};
  const values = (metadata?.catalog_specifications ?? {}) as Record<string, unknown>;
  const kept = Object.fromEntries(
    Object.entries(values).filter(([key, value]) =>
      fits(
        version?.fields.find((field) => field.key === key),
        value,
      ),
    ),
  );
  // Medusa merges the metadata: an empty value removes the key.
  return {
    catalog_family_id: version?.family_id ?? "",
    catalog_family_version_id: version?.id ?? "",
    catalog_specifications: Object.keys(kept).length ? kept : "",
  };
}
