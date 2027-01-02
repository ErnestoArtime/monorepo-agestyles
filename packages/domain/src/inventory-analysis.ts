/** Minimal offer fields used by the inventory analysis; no app or API dependency. */
export type InventoryOffer = {
  product_id: string;
  variant_id: string;
  sku: string | null;
  price: number | null;
  currency_code: string;
  available: number | null;
};

export type CatalogProduct = {
  id: string;
  title?: string;
  thumbnail?: string | null;
  status?: string;
  categories?: { name: string }[];
  variants?: { id: string; title?: string; sku?: string | null }[];
  attributes?: { name: string; values?: { name: string }[] }[];
  product_attribute_values?: { name: string; attribute?: { name?: string } }[];
};
export type InventoryItem = {
  id: string;
  title?: string;
  sku?: string;
  variants?: {
    id?: string;
    title?: string;
    sku?: string | null;
    product?: { id: string; title?: string; thumbnail?: string | null } | null;
  }[];
  location_levels?: Level[];
};
export type Level = {
  id?: string;
  location_id?: string;
  stocked_quantity?: number;
  reserved_quantity?: number;
  location?: { name?: string };
};
export const dimensions = {
  kind: "Tipo",
  size: "Talla",
  brand: "Marca",
  color: "Color",
  category: "Categoría",
  warehouse: "Almacén",
  status: "Publicación",
  activity: "Movimientos",
  quality: "Datos de stock",
} as const;
export type Dimension = keyof typeof dimensions;
export type Filters = Partial<Record<Dimension, string>> & { min?: string; max?: string };
export type Fact = Record<Dimension, string> & {
  price: number | null;
  physical: number | null;
  reserved: number | null;
  available: number | null;
  productId?: string;
};
const clean = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
const sizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL"];
const colors =
  /\b(negro|negra|blanco|blanca|azul|gris|rojo|roja|verde|rosa|beige|amarillo|amarilla|naranja|morado|morada|violeta|fucsia|granate|turquesa|marron|carmelita|crema|multicolor)\b/;
const label = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
function kind(title: string) {
  const t = clean(title);
  if (/^(camisetas?|pullovers?|pulover(es)?|t-shirts?)\b/.test(t)) return "Pullovers";
  if (/^(shorts?|pantalones cortos)\b/.test(t)) return "Shorts";
  if (/^bermudas?\b/.test(t)) return "Bermudas";
  if (/^polos?\b/.test(t)) return "Polos";
  if (/\b(jeans?|vaqueros?)\b/.test(t)) return "Jeans";
  return label(title.trim().match(/^[\p{L}]{3,}/u)?.[0] ?? "Sin tipo");
}
function attribute(p: CatalogProduct | undefined, match: RegExp, parts: string[]) {
  const values = new Set(
    [
      ...(p?.attributes ?? []).flatMap((a) =>
        match.test(clean(a.name ?? "")) ? (a.values ?? []).map((v) => v.name) : [],
      ),
      ...(p?.product_attribute_values ?? []).flatMap((v) =>
        match.test(clean(v.attribute?.name ?? "")) ? [v.name] : [],
      ),
    ].filter(Boolean),
  );
  return (
    [...values].find((v) => parts.includes(clean(v))) ??
    (values.size === 1 ? [...values][0] : undefined)
  );
}
export function catalogIndex(products: CatalogProduct[], offers: InventoryOffer[]) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const byVariant = new Map(offers.map((o) => [o.variant_id, o]));
  const bySku = new Map<string, InventoryOffer | null>();
  for (const o of offers) if (o.sku) bySku.set(o.sku, bySku.has(o.sku) ? null : o);
  return (item: InventoryItem) => {
    const linked = item.variants?.find((v) => v.product?.id);
    const sku = item.sku ? bySku.get(item.sku) : null;
    const offer =
      (linked?.id ? byVariant.get(linked.id) : undefined) ??
      (sku &&
      (!linked?.product || sku.product_id === linked.product.id) &&
      (!linked?.id || sku.variant_id === linked.id)
        ? sku
        : null);
    const id = linked?.product?.id ?? offer?.product_id;
    const p = id ? byId.get(id) : undefined;
    const product = p?.title || linked?.product?.title || "";
    const listed = p?.variants?.find((v) => v.id === (linked?.id ?? offer?.variant_id));
    const variant = linked?.title || listed?.title || "";
    const parts = clean(variant).split(/\s*\/\s*/);
    const size = parts.find(
      (v) =>
        sizes.includes(v.toUpperCase()) || /^(mx\s*)?\d{1,3}([.,]\d+)?$|^\d+xl$|^unica$/.test(v),
    );
    const color =
      attribute(p, /^colou?r$/, parts) ??
      parts.find((v) => colors.test(v)) ??
      clean(product).match(colors)?.[0];
    const title = product || item.title || "";
    const explicitKind = attribute(p, /^tipo( de (producto|prenda))?$/, parts);
    return {
      // The one of the sheet; the offer and the item keep the one they were created with (AG-304).
      sku: linked?.sku || listed?.sku || offer?.sku || item.sku || "",
      name:
        id && product
          ? {
              id,
              product,
              variant: !variant || /^default( variant| title)?$/i.test(variant) ? null : variant,
              thumbnail: p?.thumbnail ?? linked?.product?.thumbnail,
            }
          : undefined,
      fields: {
        productId: id,
        kind:
          explicitKind &&
          !/^(jeans?|vaqueros?|camisetas?|polos?|bermudas?|shorts?|pullovers?)$/i.test(explicitKind)
            ? explicitKind
            : kind(explicitKind ?? title),
        size:
          (size ?? attribute(p, /^talla/, parts))?.toUpperCase().replace(/^MX\s*/, "") ||
          "Sin talla",
        color: color
          ? label(clean(color).replace(/^(negr|blanc|roj|amarill|morad)a\b/, "$1o"))
          : "Sin color",
        brand: attribute(p, /^marca$/, parts) ?? "Sin marca",
        category:
          p?.categories
            ?.map((c) => c.name)
            .filter(Boolean)
            .join(" / ") || "Sin categoría",
        status:
          p?.status === "published"
            ? "Publicado"
            : p?.status === "draft"
              ? "Borrador"
              : p?.status === "rejected"
                ? "Rechazado"
                : p?.status === "proposed"
                  ? "En revisión"
                  : "Sin estado",
        price:
          offer?.currency_code?.toLowerCase() === "usd" &&
          offer.price != null &&
          Number.isFinite(offer.price) &&
          offer.price >= 0
            ? offer.price
            : null,
      },
    };
  };
}
export function levelFact(
  fields: ReturnType<ReturnType<typeof catalogIndex>>["fields"],
  level: Level,
  active?: boolean,
): Fact {
  const physical = level.stocked_quantity == null ? null : Number(level.stocked_quantity);
  const reserved = physical === null ? null : Number(level.reserved_quantity ?? 0);
  return {
    ...fields,
    physical,
    reserved,
    available: physical === null ? null : Math.max(0, physical - (reserved ?? 0)),
    warehouse: level.location?.name || (level.location_id ? "Almacén" : "Sin almacén"),
    quality:
      physical !== null ? "Con cantidad" : level.location_id ? "Sin cantidad" : "Sin almacén",
    activity:
      active === undefined ? "Sin consultar" : active ? "Con movimientos" : "Sin movimientos",
  };
}
export function admits(f: Fact, filters: Filters) {
  for (const key of Object.keys(dimensions) as Dimension[])
    if (filters[key] && filters[key] !== f[key]) return false;
  for (const key of ["min", "max"] as const) {
    const text = filters[key]?.trim();
    if (!text) continue;
    const n = Number(text.replace(",", "."));
    if (!Number.isFinite(n) || f.price === null || (key === "min" ? f.price < n : f.price > n))
      return false;
  }
  return true;
}
type Entry = { fact: Fact };
export function totals(rows: Entry[]) {
  let physical = 0,
    reserved = 0,
    available = 0,
    cents = 0,
    unknown = 0,
    unpriced = 0,
    missingWarehouse = 0;
  const products = new Set<string>();
  for (const { fact: f } of rows) {
    if (f.productId) products.add(f.productId);
    if (f.physical === null) {
      unknown++;
      if (f.quality === "Sin almacén") missingWarehouse++;
      continue;
    }
    physical += f.physical;
    reserved += f.reserved ?? 0;
    available += f.available ?? 0;
    if (f.price === null) unpriced += f.physical;
    else cents += Math.round(f.price * 100) * f.physical;
  }
  return {
    physical,
    reserved,
    available,
    value: cents / 100,
    unknown,
    missingWarehouse,
    unpriced,
    products: products.size,
  };
}
export function breakdown(rows: Entry[], key: Dimension) {
  const groups = new Map<string, Entry[]>();
  for (const row of rows) {
    const name = row.fact[key];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(row);
  }
  const rank = (s: string) => (sizes.includes(s) ? sizes.indexOf(s) : /^\d/.test(s) ? 20 : 30);
  return [...groups]
    .map(([name, group]) => ({ name, ...totals(group), count: group.length }))
    .sort(
      (a, b) =>
        (key === "size" ? rank(a.name) - rank(b.name) : b.physical - a.physical) ||
        a.name.localeCompare(b.name, "es", { numeric: true }),
    );
}

// A row contains the identifiers actually available to this role, including the old inventory SKU.
type SearchableInventoryRow = { title: string; sku: string; fact: Fact; item?: InventoryItem };

/** Accent-insensitive words; explicit SKU and size terms avoid matching unrelated titles. */
export function inventorySearch(query: string) {
  const words = clean(query).split(/\s+/).filter(Boolean);
  const skuOnly = words.length > 1 && /^(sku|codigo):?$/.test(words[0]!);
  if (skuOnly) words.shift();
  const requestedSizes: string[] = [];
  const terms: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (!skuOnly && /^tallas?:?$/.test(word)) {
      if (words[i + 1]) requestedSizes.push(words[++i]!);
    } else if (!skuOnly && words.length === 1 && sizes.includes(word.toUpperCase())) {
      requestedSizes.push(word);
    } else {
      terms.push(word);
    }
  }
  return ({ title, sku, fact, item }: SearchableInventoryRow) => {
    if (requestedSizes.some((size) => clean(fact.size) !== size)) return false;
    if (!terms.length) return true;
    const codes = [sku, item?.sku, ...(item?.variants ?? []).map((variant) => variant.sku)];
    const text = clean(
      (skuOnly
        ? codes
        : [
            ...codes,
            title,
            fact.warehouse,
            fact.size,
            fact.kind,
            fact.brand,
            fact.color,
            fact.category,
          ]
      )
        .filter(Boolean)
        .join(" "),
    );
    return terms.every((word) =>
      !skuOnly && /^(pullover|pulover)(es|s)?$|^camisetas?$/.test(word)
        ? /\b(pullover|pulover)(es|s)?\b|\bcamisetas?\b/.test(text)
        : text.includes(word),
    );
  };
}

/** Choices reflect all other filters, but keep the selected value even when it matches nothing. */
export function inventoryFacetChoices(rows: Entry[], filters: Filters, dimension: Dimension) {
  const scope = { ...filters, [dimension]: undefined };
  const counts = new Map<string, number>();
  for (const { fact } of rows) {
    if (!admits(fact, scope)) continue;
    const name = fact[dimension];
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const selected = filters[dimension];
  if (selected && !counts.has(selected)) counts.set(selected, 0);
  const rank = (s: string) => (sizes.includes(s) ? sizes.indexOf(s) : /^\d/.test(s) ? 20 : 30);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort(
      (a, b) =>
        (dimension === "size" ? rank(a.value) - rank(b.value) : b.count - a.count) ||
        a.value.localeCompare(b.value, "es", { numeric: true }),
    );
}
