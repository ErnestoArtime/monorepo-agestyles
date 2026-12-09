import type { DescribeInput } from "./draft";

/**
 * «Buscar datos del producto». A search engine (Tavily) finds pages; a model then writes down only
 * what those pages say, each fact tied to the page it came from. The result always says whether the
 * web was searched, with which query and from which pages, so the person can open them and check.
 * Nothing found here goes into a product without a person reading it.
 */
export type ResearchSource = { title: string; url: string; snippet: string };
export type ResearchFact = { text: string; source: number };
export type ResearchResult = {
  /** True only when the search engine answered with at least one page. */
  searched: boolean;
  query: string;
  facts: ResearchFact[];
  sources: ResearchSource[];
  /** Spanish note for the person: what was found, or why nothing is shown. */
  note: string;
};

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class ResearchError extends Error {
  readonly code: "not_configured" | "failed";

  constructor(message: string, code: "not_configured" | "failed") {
    super(message);
    this.name = "ResearchError";
    this.code = code;
  }
}

/** Search engines from the environment, in the order they are tried: Keenable first, Tavily as backup. */
export function searchEngines(env: Record<string, string | undefined>) {
  const engines: { engine: "tavily" | "keenable"; apiKey: string }[] = [];
  const keenable = env.KEENABLE_API_KEY?.trim();
  const tavily = env.TAVILY_API_KEY?.trim();
  if (keenable) engines.push({ engine: "keenable", apiKey: keenable });
  if (tavily) engines.push({ engine: "tavily", apiKey: tavily });
  return engines;
}

/** Only the product's own data goes to the search engine. */
export function searchQuery(input: DescribeInput): string {
  const seen = new Set<string>();
  const words = [input.brand, input.title, input.category]
    .filter(Boolean)
    .join(" ")
    .split(/\s+/)
    .filter((word) => {
      const key = word.toLowerCase();
      if (!word || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return words.join(" ").slice(0, 150);
}

/** A short name without a brand can match many unrelated products. */
export const isGenericName = (input: DescribeInput) =>
  !input.brand?.trim() && input.title.trim().split(/\s+/).length < 3;

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function buildFactsPrompt(input: DescribeInput, sources: ResearchSource[]): string {
  return [
    "Extrae datos verificables de un producto a partir de los resultados de búsqueda de abajo.",
    "Reglas obligatorias:",
    "- Usa solo lo que dice el texto de cada resultado; no añadas nada de tu conocimiento.",
    "- Cada dato debe corresponder exactamente a este producto o modelo; si el nombre es genérico o los resultados hablan de otros modelos, no devuelvas datos.",
    "- No incluyas precios, ofertas, garantías ni disponibilidad.",
    "- Máximo 6 datos, cada uno una frase corta en español, con el número del resultado del que sale.",
    'Responde solo con JSON: {"facts":[{"text":"...","source":1}]}. Si no hay nada fiable: {"facts":[]}',
    "",
    `Producto: ${input.title}${input.brand ? ` (marca ${input.brand})` : ""}`,
    "",
    ...sources.map((s, i) => `Resultado ${i + 1} — ${s.title}\n${s.snippet}`),
  ].join("\n");
}

/** Keeps only facts tied to an existing page whose text really contains their numbers. */
export function parseFacts(text: string, sources: ResearchSource[]): ResearchFact[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let raw: unknown;
  try {
    raw = (JSON.parse(text.slice(start, end + 1)) as { facts?: unknown }).facts;
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const facts: ResearchFact[] = [];
  for (const item of raw.slice(0, 6)) {
    const { text: fact, source } = (item ?? {}) as { text?: unknown; source?: unknown };
    if (typeof fact !== "string" || typeof source !== "number") continue;
    const page = sources[source - 1];
    const sentence = fact.replace(/\s+/g, " ").trim().slice(0, 240);
    if (!page || sentence.length < 8) continue;
    const pageText = plain(`${page.title} ${page.snippet}`);
    const numbers = sentence.match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) ?? [];
    if (numbers.some((n) => !pageText.includes(plain(n)))) continue;
    facts.push({ text: sentence, source });
  }
  return facts;
}

export async function researchProduct(
  input: DescribeInput,
  options: {
    /** Search engines in order: the first that answers with pages is used, the rest are the backup. */
    search: { engine: "tavily" | "keenable"; apiKey: string }[];
    /** Asks a model for a plain-text answer (null when none answers). */
    complete: (prompt: string) => Promise<string | null>;
  },
  fetchImpl: FetchLike,
  timeoutMs = 30_000,
): Promise<ResearchResult> {
  const engines = options.search.filter((engine) => engine.apiKey?.trim());
  if (!engines.length)
    throw new ResearchError("Product search needs a search key.", "not_configured");
  const query = searchQuery(input);
  const none = (note: string): ResearchResult => ({
    searched: false,
    query,
    facts: [],
    sources: [],
    note,
  });

  const call = async (url: string, headers: Record<string, string>, body: unknown) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  let answered = false;
  const sources: ResearchSource[] = [];
  for (const { engine, apiKey } of engines.map((e) => ({
    engine: e.engine,
    apiKey: e.apiKey.trim(),
  }))) {
    const found =
      engine === "tavily"
        ? ((await call(
            "https://api.tavily.com/search",
            { authorization: `Bearer ${apiKey}` },
            { query, max_results: 5, search_depth: "basic", include_answer: false },
          )) as { results?: { title?: string; url?: string; content?: string }[] } | null)
        : ((await call(
            "https://api.keenable.ai/v1/search",
            { "x-api-key": apiKey },
            { query, max_results: 5, snippet_max_length: 700 },
          )) as { results?: { title?: string; url?: string; snippet?: string }[] } | null);
    if (!found) continue;
    answered = true;
    for (const result of found.results ?? []) {
      const text = "content" in result ? result.content : result.snippet;
      if (!result.url || !/^https?:\/\//.test(result.url) || !text) continue;
      sources.push({
        title: (result.title || new URL(result.url).hostname).slice(0, 120),
        url: result.url,
        snippet: text.replace(/\s+/g, " ").slice(0, 700),
      });
    }
    if (sources.length) break;
  }
  if (!answered) throw new ResearchError("Product search is not available right now.", "failed");
  if (!sources.length) return none("No se encontraron páginas sobre este producto en internet.");

  const prompt = buildFactsPrompt(input, sources);
  const reply = await options.complete(prompt).catch(() => null);
  if (reply) {
    const facts = parseFacts(reply, sources);
    return {
      searched: true,
      query,
      facts,
      sources,
      note: facts.length
        ? isGenericName(input)
          ? "El nombre es genérico: estos datos pueden ser de otro producto. Abre cada fuente y comprueba que es el tuyo antes de usarlos."
          : "Datos encontrados en internet. Abre cada fuente y confírmalos antes de usarlos."
        : "Se buscó en internet, pero no hay datos fiables para este producto. Las páginas encontradas se muestran por si quieres revisarlas.",
    };
  }
  return {
    searched: true,
    query,
    facts: [],
    sources,
    note: "Se buscó en internet y se muestran las páginas encontradas, pero no se pudieron extraer datos ahora.",
  };
}
