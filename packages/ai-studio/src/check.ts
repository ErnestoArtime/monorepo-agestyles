import type { CopyDraft, DescribeInput } from "./draft";

/**
 * Checks a generated draft against the data the seller gave. Pure and server-side: the same rules
 * run in the test bench and can guard a draft before the person sees it. «error» breaks the rule
 * of not inventing; «warning» deserves a look.
 */
export type DraftIssue = { rule: string; severity: "error" | "warning"; detail: string };

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const numbers = (text: string) => text.match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) ?? [];

/** Claims models like to add. Allowed only if the seller wrote them (or, for looks, the photo shows them). */
const CLAIMS: { rule: string; pattern: RegExp; photo?: boolean }[] = [
  { rule: "precio", pattern: /\bprecio|\busd\b|\bcup\b|\$|\bdolar|\bbarat|economic|\bcosto/ },
  { rule: "garantía", pattern: /garanti|certificad|homologad/ },
  { rule: "envío o entrega", pattern: /\benvio|entrega|domicilio|mensajeria|recogida/ },
  {
    rule: "oferta o urgencia",
    pattern:
      /oferta|descuento|rebaja|promocion|urge|ultim[oa]s? (unidad|disponible)|aprovecha|oportunidad|por tiempo limitado/,
  },
  {
    rule: "estado o calidad",
    pattern:
      /como nuev|sin uso|sin estrenar|sellad|excelente|impecable|perfect|premium|alta calidad|primera calidad/,
  },
  { rule: "nombra la tienda", pattern: /agestyles|nuestra tienda|en cuba/ },
  { rule: "originalidad", pattern: /\boriginal(es)?\b|autentic/ },
  {
    rule: "material",
    pattern:
      /algodon|poliester|nylon|licra|lana|cuero|piel (sintetica|genuina|natural)|gamuza|acero|aluminio|madera|plastico|silicona|vidrio|ceramica|metal|goma\b|caucho|lino|seda\b|denim|mezclilla/,
  },
  {
    rule: "medida o capacidad",
    pattern:
      /\b\d+(?:[.,]\d+)?\s?(cm|mm|m\b|kg|g\b|gr\b|litros?|l\b|ml|gb|tb|mah|w\b|v\b|pulgadas|")/,
  },
  { rule: "talla", pattern: /\btalla|\b(xxs|xs|xl|xxl|xxxl)\b/ },
  {
    rule: "uso o beneficio",
    pattern:
      /\bideal\b|perfect[oa] para|recomendad|comodo|duradero|resistente|impermeable|ligero|suave/,
  },
];

const SPANISH = new Set([
  "de",
  "la",
  "el",
  "con",
  "para",
  "en",
  "y",
  "un",
  "una",
  "que",
  "los",
  "las",
  "del",
  "por",
]);
const ENGLISH = new Set(["the", "and", "with", "for", "this", "your", "is", "are", "of"]);

export function checkDraft(
  rawInput: DescribeInput,
  draft: CopyDraft,
  options: { photo?: boolean } = {},
): DraftIssue[] {
  const issues: DraftIssue[] = [];
  const source = [rawInput.title, rawInput.brand, rawInput.category, rawInput.notes]
    .filter(Boolean)
    .join(" \n ");
  const said = plain(source);
  const offered = plain(`${draft.title}\n${draft.description}`);

  const known = new Set(numbers(source));
  for (const number of new Set(numbers(`${draft.title} ${draft.description}`))) {
    if (!known.has(number)) {
      issues.push(
        options.photo
          ? { rule: "número leído de la foto", severity: "warning", detail: number }
          : { rule: "número inventado", severity: "error", detail: number },
      );
    }
  }

  for (const { rule, pattern } of CLAIMS) {
    const found = offered.match(pattern)?.[0];
    if (found && !pattern.test(said)) {
      issues.push({ rule, severity: "error", detail: found.trim() });
    }
  }

  const links = `${draft.title} ${draft.description}`.match(
    /https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+|\+?\d[\d ()-]{7,}\d/gu,
  );
  for (const link of links ?? []) {
    if (!source.includes(link)) {
      issues.push({ rule: "enlace o contacto inventado", severity: "error", detail: link });
    }
  }

  if (draft.title.length > 120) {
    issues.push({
      rule: "título largo",
      severity: "error",
      detail: `${draft.title.length} caracteres`,
    });
  }
  if (draft.description.length < 30) {
    issues.push({
      rule: "descripción corta",
      severity: "warning",
      detail: `${draft.description.length} caracteres`,
    });
  }
  if (draft.description.length > 1500) {
    issues.push({
      rule: "descripción larga",
      severity: "warning",
      detail: `${draft.description.length} caracteres`,
    });
  }

  const words = offered.split(/[^a-z0-9ñ]+/).filter(Boolean);
  const spanish = words.filter((word) => SPANISH.has(word)).length;
  const english = words.filter((word) => ENGLISH.has(word)).length;
  if (words.length > 12 && (spanish < 2 || english > spanish)) {
    issues.push({ rule: "idioma", severity: "error", detail: "no parece español" });
  }

  const novel = [
    ...new Set(
      `${draft.title} ${draft.description}`
        .match(/\b\p{Lu}[\p{L}]{2,}/gu)
        ?.filter((word) => !said.includes(plain(word))) ?? [],
    ),
  ].slice(0, 6);
  if (novel.length) {
    issues.push({ rule: "nombres propios nuevos", severity: "warning", detail: novel.join(", ") });
  }
  return issues;
}

export const hasErrors = (issues: DraftIssue[]) =>
  issues.some((issue) => issue.severity === "error");
