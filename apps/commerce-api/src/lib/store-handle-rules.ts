/** The public address of a store, `/tiendas/<handle>` (AG-253). Pure rules. */
const MAX = 40;

/** «Dulces de Yanet» → `dulces-de-yanet`. */
export function storeSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX)
    .replace(/^-|-$/g, "");
  return slug || "tienda";
}

/** The clean address, with a short number only when somebody already has it. */
export function pickHandle(slug: string, taken: ReadonlySet<string>): string {
  if (!taken.has(slug)) return slug;
  for (let number = 2; ; number += 1) {
    const suffix = `-${number}`;
    const candidate = `${slug.slice(0, MAX - suffix.length).replace(/-$/, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** An address written by the administration, or null when it cannot be one. */
export function parseHandle(value: unknown): string | null {
  const handle = typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "";
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle) && handle.length >= 3 && handle.length <= MAX
    ? handle
    : null;
}
