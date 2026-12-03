/**
 * AG-80: the look of a store's public page. A store does not get free-form themes: it picks one
 * option on each of four axes (structure, accent, product card, header), so every combination is
 * a design we have checked in light and dark mode and on a phone. Pure rules shared by the API
 * (validation), Negocio (editor and preview) and Catálogo (rendering).
 */

export class StoreTemplateError extends Error {}

export const STRUCTURES = ["vitrina", "catalogo", "escaparate", "menu"] as const;
export const ACCENTS = ["azul", "verde", "granate"] as const;
export const CARDS = ["cuadrada", "vertical", "horizontal"] as const;
export const HEADERS = ["centrado", "izquierda", "texto"] as const;

export type Structure = (typeof STRUCTURES)[number];
export type Accent = (typeof ACCENTS)[number];
export type Card = (typeof CARDS)[number];
export type Header = (typeof HEADERS)[number];

export type StoreTemplate = {
  structure: Structure;
  accent: Accent;
  card: Card;
  header: Header;
};

/** What a store without a choice looks like: the page as it was before templates. */
export const DEFAULT_TEMPLATE: StoreTemplate = {
  structure: "vitrina",
  accent: "azul",
  card: "vertical",
  header: "izquierda",
};

export const STRUCTURE_LABEL: Record<Structure, string> = {
  vitrina: "Vitrina",
  catalogo: "Catálogo",
  escaparate: "Escaparate",
  menu: "Menú",
};
export const STRUCTURE_HINT: Record<Structure, string> = {
  vitrina: "Rejilla de productos con portada. Sirve para casi todo.",
  catalogo: "Lista compacta con precios. Ideal para muchos productos.",
  escaparate: "Portada grande y productos con más presencia.",
  menu: "Lista con descripción y precio a la derecha, pensada para comida.",
};
export const ACCENT_LABEL: Record<Accent, string> = {
  azul: "Azul noche",
  verde: "Verde",
  granate: "Granate",
};
export const CARD_LABEL: Record<Card, string> = {
  cuadrada: "Cuadrada",
  vertical: "Vertical",
  horizontal: "Horizontal",
};
export const HEADER_LABEL: Record<Header, string> = {
  centrado: "Logo centrado",
  izquierda: "Logo a la izquierda",
  texto: "Solo texto",
};

/** Cards that make no sense with a structure are replaced, so no combination looks broken. */
const FORCED_CARD: Partial<Record<Structure, Card>> = {
  catalogo: "horizontal",
  menu: "horizontal",
};

/** The card actually drawn: lists always use the horizontal card. */
export function effectiveCard(template: StoreTemplate): Card {
  return FORCED_CARD[template.structure] ?? template.card;
}

function pick<T extends string>(options: readonly T[], value: unknown, label: string): T {
  if (typeof value === "string" && (options as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new StoreTemplateError(`Elige una opción válida para ${label}.`);
}

/** Reads and checks what the store chose. Throws `StoreTemplateError` with a Spanish message. */
export function parseStoreTemplate(body: unknown): StoreTemplate {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  return {
    structure: pick(STRUCTURES, raw.structure, "la estructura"),
    accent: pick(ACCENTS, raw.accent, "el color"),
    card: pick(CARDS, raw.card, "la tarjeta de producto"),
    header: pick(HEADERS, raw.header, "la cabecera"),
  };
}

/** What is stored, tolerating anything: unknown or missing values fall back to the default. */
export function readStoreTemplate(stored: unknown): StoreTemplate {
  const raw = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const safe = <T extends string>(options: readonly T[], value: unknown, fallback: T): T =>
    typeof value === "string" && (options as readonly string[]).includes(value)
      ? (value as T)
      : fallback;
  return {
    structure: safe(STRUCTURES, raw.structure, DEFAULT_TEMPLATE.structure),
    accent: safe(ACCENTS, raw.accent, DEFAULT_TEMPLATE.accent),
    card: safe(CARDS, raw.card, DEFAULT_TEMPLATE.card),
    header: safe(HEADERS, raw.header, DEFAULT_TEMPLATE.header),
  };
}

export function isDefaultTemplate(template: StoreTemplate): boolean {
  return (
    template.structure === DEFAULT_TEMPLATE.structure &&
    template.accent === DEFAULT_TEMPLATE.accent &&
    template.card === DEFAULT_TEMPLATE.card &&
    template.header === DEFAULT_TEMPLATE.header
  );
}

/**
 * The header needs something to show: without a logo «logo» layouts fall back to text, and a
 * store without a banner cannot use the big storefront cover.
 */
export function fitTemplate(
  template: StoreTemplate,
  content: { hasLogo: boolean; hasBanner: boolean },
): StoreTemplate {
  return {
    ...template,
    structure:
      template.structure === "escaparate" && !content.hasBanner ? "vitrina" : template.structure,
    header: template.header !== "texto" && !content.hasLogo ? "texto" : template.header,
  };
}
