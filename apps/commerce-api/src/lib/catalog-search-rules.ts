/**
 * How the Tienda search compares words (AG-256): each word on its own, without accents, with a
 * simple plural and a short list of names that mean the same in Cuba. Pure rules, no imports.
 */

/** Each group is one thing with several names; «|» separates them. */
const SYNONYMS = [
  "tenis|zapatilla|zapato deportivo",
  "zapato|calzado",
  "celular|movil|telefono|smartphone",
  "pulover|pullover|camiseta|t shirt",
  "short|bermuda|pantalon corto",
  "jean|pitusa|vaquero|pantalon mezclilla",
  "saya|falda",
  "chancleta|chancla|sandalia",
  "cartera|bolso",
  "espejuelos|gafas|lentes",
  "blumer|panty|braga",
  "ajustador|sosten|brasier",
  "trusa|bañador|traje baño",
  "medias|calcetines",
  "arete|pendiente",
  "bocina|altavoz|bafle",
  "audifono|auricular",
  "laptop|portatil",
  "refrigerador|frigorifico|nevera",
];
const FILLERS = new Set(
  "a al con de del el en la las los o para por sin un una unas unos y".split(" "),
);

export const foldText = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const split = (text: string) =>
  foldText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The same titles and names are compared on every search, so their words are kept. */
const known = new Map<string, string[]>();
function wordsOf(text: string): string[] {
  let words = known.get(text);
  if (!words) {
    if (known.size >= 20_000) known.clear();
    known.set(text, (words = split(text)));
  }
  return words;
}

/** «luz» and «luces», «pantalon» and «pantalones», «zapato» and «zapatos». */
function sameWord(wanted: string, word: string): boolean {
  if (wanted === word) return true;
  // «M» is a size and «40» a number: neither is the beginning of something else.
  if (wanted.length < 3) return false;
  if (/^\d+$/.test(wanted)) return word.startsWith(wanted) && !/\d/.test(word[wanted.length]!);
  if (word.startsWith(wanted)) return true;
  if (wanted.length > 3 && wanted.endsWith("s") && word.startsWith(wanted.slice(0, -1)))
    return true;
  return (
    (wanted.length > 4 && wanted.endsWith("es") && word === wanted.slice(0, -2)) ||
    (wanted.endsWith("ces") && word === `${wanted.slice(0, -3)}z`) ||
    (wanted.endsWith("z") && word === `${wanted.slice(0, -1)}ces`)
  );
}

/** Whole names only: «short» while it is being typed as «sho» is not yet a synonym. */
const sameName = (a: string, b: string) =>
  a === b || a === `${b}s` || b === `${a}s` || a === `${b}es`;

const GROUPS = SYNONYMS.map((group) => group.split("|").map(split));

/** One thing asked for: its own words and the other names of it. All words of a name must appear. */
type Term = { words: string[]; others: string[][] };
export type SearchTerms = { phrase: string; terms: Term[] };

export function searchTerms(text: string): SearchTerms {
  const all = split(text);
  const meaningful = all.filter((word) => !FILLERS.has(word));
  const words = meaningful.length ? meaningful : all;
  const terms: Term[] = [];
  for (let at = 0; at < words.length;) {
    // The longest name first: «pantalon de mezclilla» is one thing, not two.
    let found: { size: number; others: string[][] } | null = null;
    for (const group of GROUPS)
      for (const name of group)
        if (
          name.length > (found?.size ?? 0) &&
          name.every((word, i) => words[at + i] !== undefined && sameName(words[at + i]!, word))
        )
          found = { size: name.length, others: group.filter((other) => other !== name) };
    const size = found?.size ?? 1;
    terms.push({ words: words.slice(at, at + size), others: found?.others ?? [] });
    at += size;
  }
  return { phrase: foldText(text).trim(), terms };
}

const has = (tokens: string[], names: string[]) =>
  names.every((name) => tokens.some((token) => sameWord(name, token)));

/**
 * How well a product answers: 0 all in the title as written, 1 in the title with another name,
 * 2 with its category, brand, store or options; null when some word is nowhere.
 */
export function searchRank(
  { phrase, terms }: SearchTerms,
  title: string,
  rest: readonly string[],
): 0 | 1 | 2 | null {
  // A piece of a word also counts in the title, as it always has while typing.
  if (foldText(title).includes(phrase)) return 0;
  if (!terms.length) return null;
  const inTitle = wordsOf(title);
  let rank: 0 | 1 | 2 = 0;
  let everywhere: string[] | null = null;
  for (const { words, others } of terms) {
    if (has(inTitle, words)) continue;
    if (others.some((name) => has(inTitle, name))) {
      if (rank < 1) rank = 1;
      continue;
    }
    everywhere ??= [...inTitle, ...rest.flatMap(wordsOf)];
    const all = everywhere;
    if (![words, ...others].some((name) => has(all, name))) return null;
    rank = 2;
  }
  return rank;
}
