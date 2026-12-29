/**
 * The shared list of colours (AG-250): the same kind of global attribute as the sizes. Pure rules;
 * `color-list.ts` reads and creates it.
 */
export const COLOR_NAME = "Color";
export const DEFAULT_COLORS = [
  "Negro",
  "Blanco",
  "Gris",
  "Beige",
  "Marrón",
  "Rojo",
  "Vino",
  "Rosa",
  "Naranja",
  "Amarillo",
  "Verde",
  "Verde oliva",
  "Turquesa",
  "Azul",
  "Azul marino",
  "Morado",
  "Dorado",
  "Plateado",
  "Multicolor",
];
/** Values Mercur's own seed gives its «Color» list: their Spanish names are offered instead. */
const SEEDED = new Set(
  "black white grey brown green blue red yellow orange purple pink".split(" "),
);
export const MAX_COLORS = 20;
export const MAX_NEW_VARIANTS = 60;

export type ColorValue = { id: string; name: string; is_active?: boolean; rank?: number | null };
export type ColorList = {
  id: string;
  name: string;
  type?: string;
  product_id?: string | null;
  is_active?: boolean;
  is_variant_axis?: boolean;
  metadata?: Record<string, unknown> | null;
  values?: ColorValue[];
};

export const colorKey = (name: string) =>
  name.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();

/** The marked list, or a global one already called «Color» that can make variants. */
export function pickColorList(lists: ColorList[]): ColorList | null {
  const usable = lists.filter(
    (list) => !list.product_id && list.is_variant_axis && list.type === "multi_select",
  );
  return (
    usable.find((list) => list.metadata?.agestyles_codifier === "color") ??
    usable.find((list) => /^colou?r$/i.test(list.name.trim())) ??
    null
  );
}

/** The administration prepared the list in Codificadores (AG-254): its names and order are final. */
export const COLORS_READY = "agestyles_colors_ready";

/** What a store can choose: the list and the usual ones, without those turned off. */
export function offeredColors(list: ColorList | null): string[] {
  if (list?.is_active === false) return [];
  const values = [...(list?.values ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  if (list?.metadata?.[COLORS_READY])
    return values
      .filter(({ name, is_active }) => is_active !== false && !SEEDED.has(colorKey(name)))
      .map(({ name }) => name);
  return [
    ...DEFAULT_COLORS.filter((name) => {
      const value = values.find((row) => colorKey(row.name) === colorKey(name));
      return value?.is_active !== false;
    }),
    ...values
      .filter(
        ({ name, is_active }) =>
          is_active !== false &&
          !SEEDED.has(colorKey(name)) &&
          !DEFAULT_COLORS.some((other) => colorKey(other) === colorKey(name)),
      )
      .map(({ name }) => name),
  ];
}
