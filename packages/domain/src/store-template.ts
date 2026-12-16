/**
 * AG-80: the look of a store's public page. A store does not get free-form themes: it picks one
 * option on each of four axes (structure, accent, product card, header), so every combination is
 * a design we have checked in light and dark mode and on a phone. Pure rules shared by the API
 * (validation), Negocio (editor and preview) and Catálogo (rendering).
 *
 * AG-125: the accent may also be the store's own brand color («propio»). It is accepted only if
 * it reads as text and as a button in light mode (WCAG AA); the dark-mode variant and the text
 * color on buttons are derived here, so every page still meets AA in both themes.
 */

export class StoreTemplateError extends Error {}

export const STRUCTURES = ["vitrina", "catalogo", "escaparate", "menu"] as const;
export const ACCENTS = ["azul", "verde", "granate", "propio"] as const;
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
  /** `#rrggbb` brand color; present only when `accent` is «propio» (AG-125). */
  color?: string;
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
  propio: "Color de mi marca",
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

/** Surfaces the accent is drawn on as text: the lightest of each theme (worst case). */
const LIGHT_SURFACE = "#f7f7f4";
const DARK_SURFACE = "#1e2021";
const LIGHT_TEXT = "#ffffff";
const DARK_TEXT = "#151718";
const AA = 4.5;

export type AccentPair = { action: string; onAction: string };
export type AccentPairs = { light: AccentPair; dark: AccentPair };

/** `#abc` or `#aabbcc` (any case) to `#aabbcc`; null when it is not a hex color. */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().toLowerCase();
  const short = raw.match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const long = raw.match(/^#?([0-9a-f]{6})$/);
  return long ? `#${long[1]}` : null;
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#rrggbb` colors (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

function mixWithWhite(hex: string, amount: number): string {
  return `#${channels(hex)
    .map((value) =>
      Math.round(value + (255 - value) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function readableOn(action: string): string | null {
  if (contrastRatio(LIGHT_TEXT, action) >= AA) return LIGHT_TEXT;
  if (contrastRatio(DARK_TEXT, action) >= AA) return DARK_TEXT;
  return null;
}

/**
 * The button/text pairs for a brand color in both themes. Light mode uses the color as given and
 * rejects it when it is too light to read on a light page; dark mode lightens it just enough to
 * read on a dark page. Throws `StoreTemplateError` with a Spanish message.
 */
export function customAccentPairs(color: unknown): AccentPairs {
  const hex = normalizeHexColor(color);
  if (!hex)
    throw new StoreTemplateError("Escribe el color en formato #RRGGBB, por ejemplo #1F6B45.");
  const lightText = readableOn(hex);
  if (contrastRatio(hex, LIGHT_SURFACE) < AA || !lightText) {
    throw new StoreTemplateError(
      "Ese color es demasiado claro: no se leería sobre el fondo blanco. Elige un tono más oscuro.",
    );
  }
  for (let step = 0; step <= 20; step += 1) {
    const dark = mixWithWhite(hex, step / 20);
    const onDark = readableOn(dark);
    if (contrastRatio(dark, DARK_SURFACE) >= AA && onDark) {
      return {
        light: { action: hex, onAction: lightText },
        dark: { action: dark, onAction: onDark },
      };
    }
  }
  // Unreachable: white always reads on the dark surface and dark text reads on white.
  throw new StoreTemplateError("No se pudo preparar ese color para el modo oscuro.");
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
  const template: StoreTemplate = {
    structure: pick(STRUCTURES, raw.structure, "la estructura"),
    accent: pick(ACCENTS, raw.accent, "el color"),
    card: pick(CARDS, raw.card, "la tarjeta de producto"),
    header: pick(HEADERS, raw.header, "la cabecera"),
  };
  if (template.accent === "propio") {
    customAccentPairs(raw.color);
    template.color = normalizeHexColor(raw.color) as string;
  }
  return template;
}

/** The pairs to draw a template with: the brand color's, or null for the fixed accents. */
export function templateAccentPairs(template: StoreTemplate): AccentPairs | null {
  if (template.accent !== "propio" || !template.color) return null;
  try {
    return customAccentPairs(template.color);
  } catch {
    return null;
  }
}

/** The fixed accents' pairs, the same ones the Catálogo draws in `seller-pages.css`. Azul is the app's own. */
const FIXED_ACCENT_PAIRS: Partial<Record<Accent, AccentPairs>> = {
  verde: {
    light: { action: "#1f6b45", onAction: "#ffffff" },
    dark: { action: "#7fd1a1", onAction: "#10251a" },
  },
  granate: {
    light: { action: "#8f2a3a", onAction: "#ffffff" },
    dark: { action: "#f0a3ae", onAction: "#2a1015" },
  },
};

/** Pairs to tint the Tienda app with: fixed accent or brand color; null keeps the app's blue. */
export function accentPairsFor(template: StoreTemplate): AccentPairs | null {
  return templateAccentPairs(template) ?? FIXED_ACCENT_PAIRS[template.accent] ?? null;
}

/** What is stored, tolerating anything: unknown or missing values fall back to the default. */
export function readStoreTemplate(stored: unknown): StoreTemplate {
  const raw = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const safe = <T extends string>(options: readonly T[], value: unknown, fallback: T): T =>
    typeof value === "string" && (options as readonly string[]).includes(value)
      ? (value as T)
      : fallback;
  const template: StoreTemplate = {
    structure: safe(STRUCTURES, raw.structure, DEFAULT_TEMPLATE.structure),
    accent: safe(ACCENTS, raw.accent, DEFAULT_TEMPLATE.accent),
    card: safe(CARDS, raw.card, DEFAULT_TEMPLATE.card),
    header: safe(HEADERS, raw.header, DEFAULT_TEMPLATE.header),
  };
  if (template.accent === "propio") {
    // A stored brand color that no longer passes (or is missing) falls back to the default.
    const color = normalizeHexColor(raw.color);
    if (color && templateAccentPairs({ ...template, color })) template.color = color;
    else template.accent = DEFAULT_TEMPLATE.accent;
  }
  return template;
}

export function isDefaultTemplate(template: StoreTemplate): boolean {
  return (
    template.structure === DEFAULT_TEMPLATE.structure &&
    template.accent === DEFAULT_TEMPLATE.accent &&
    template.card === DEFAULT_TEMPLATE.card &&
    template.header === DEFAULT_TEMPLATE.header &&
    !template.color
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
