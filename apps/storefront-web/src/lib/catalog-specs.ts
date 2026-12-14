/** Characteristic filters of the public catalog (AG-124); safe to import from client code. */

/** A filterable characteristic of the selected category's family (AG-124). */
export type SpecificationFacet = {
  key: string;
  type: "select" | "number" | "boolean";
  unit_symbol?: string;
  values: { value: string; count: number }[];
};

/** `?spec=Material:Cuero&spec=Uso:Casual` → `{ Material: "Cuero", Uso: "Casual" }`. */
export function parseSpecParams(raw: string | string[] | undefined): Record<string, string> {
  const specs: Record<string, string> = {};
  for (const entry of (Array.isArray(raw) ? raw : raw ? [raw] : []).slice(0, 10)) {
    const at = entry.indexOf(":");
    const key = entry.slice(0, at).trim();
    const value = entry.slice(at + 1).trim();
    if (at > 0 && key && value) specs[key.slice(0, 80)] = value.slice(0, 120);
  }
  return specs;
}

export function specSearchParams(params: URLSearchParams, specs: Record<string, string>) {
  for (const [key, value] of Object.entries(specs)) params.append("spec", `${key}:${value}`);
  return params;
}
