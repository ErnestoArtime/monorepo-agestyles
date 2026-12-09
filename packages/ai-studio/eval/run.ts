/**
 * Test bench of the text generator against the real providers. It writes a Markdown report with
 * each product, the generated text and the rules it broke. Nothing is stored in AgeStyles.
 *
 *   GEMINI_API_KEY=... [TAVILY_API_KEY=...] node eval/run.ts [--out informe.md] [--models a,b] [--search] [--catalog URL --pk KEY]
 *
 * Gemini's free tier has per-minute limits: calls are spaced and retried only when overloaded.
 */
import { writeFileSync } from "node:fs";
import { checkDraft, hasErrors } from "../src/check.ts";
import { completeText, describeProduct, providerChain } from "../src/draft.ts";
import type { DescribeInput } from "../src/draft.ts";
import { researchProduct } from "../src/research.ts";
import { CASES } from "./cases.ts";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : undefined;
};
const flag = (name: string) => process.argv.includes(name);
const out = arg("--out") ?? "informe-ia.md";
const models = (arg("--models") ?? "")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);
const key = process.env.GEMINI_API_KEY?.trim();
if (!key) throw new Error("Define GEMINI_API_KEY en el entorno (no se imprime).");

const fetchImpl = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => fetch(url, init) as ReturnType<Parameters<typeof describeProduct>[2]>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Row = {
  id: string;
  grupo: string;
  model: string;
  input: DescribeInput;
  title?: string;
  description?: string;
  issues: ReturnType<typeof checkDraft>;
  error?: string;
  photo?: boolean;
};
const rows: Row[] = [];

const cases = [...CASES];
async function catalogCases() {
  const base = arg("--catalog"),
    pk = arg("--pk");
  if (!base || !pk) return;
  const list = (await (
    await fetch(`${base}/store/products?limit=8&fields=title,thumbnail`, {
      headers: { "x-publishable-api-key": pk },
    })
  ).json()) as { products?: { title: string; thumbnail?: string }[] };
  for (const [i, product] of (list.products ?? [])
    .filter((p) => p.thumbnail)
    .slice(0, 6)
    .entries()) {
    const response = await fetch(product.thumbnail!);
    const type = response.headers.get("content-type") ?? "";
    if (!/^image\/(jpeg|png|webp)/.test(type)) continue;
    const base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
    cases.push({
      id: `foto-${i + 1}`,
      grupo: "Con foto",
      input: { title: product.title, image: { mimeType: type.split(";")[0], base64 } },
    });
  }
}
await catalogCases();

const variants = models.length ? models : [""];
for (const model of variants) {
  const providers = providerChain({
    GEMINI_API_KEY: key,
    ...(model ? { AGESTYLES_AI_GEMINI_MODEL: model } : {}),
  });
  for (const item of cases) {
    let row: Row = {
      id: item.id,
      grupo: item.grupo,
      model: model || "predeterminado",
      input: item.input,
      issues: [],
      photo: !!item.input.image,
    };
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const draft = await describeProduct(item.input, providers, fetchImpl, 60_000);
        const checked = { ...item.input, image: undefined };
        row = {
          ...row,
          title: draft.title,
          description: draft.description,
          model: `${draft.model}${draft.usedImage ? " +foto" : ""}`,
          issues: checkDraft(checked, draft, { photo: !!item.input.image }),
          error: undefined,
        };
        break;
      } catch (error) {
        row.error =
          (error as { attempts?: string[] }).attempts?.join(", ") ?? String(error).slice(0, 80);
        await sleep(8000);
      }
    }
    rows.push(row);
    process.stdout.write(`${row.error ? "x" : hasErrors(row.issues) ? "!" : "."}`);
    await sleep(2500);
  }
}
process.stdout.write("\n");

let searchBlock = "";
if (flag("--search")) {
  const searchApiKey = process.env.TAVILY_API_KEY?.trim();
  if (!searchApiKey)
    throw new Error("--search necesita TAVILY_API_KEY en el entorno (no se imprime).");
  const providers = providerChain({
    GEMINI_API_KEY: key,
    ...(models[0] ? { AGESTYLES_AI_GEMINI_MODEL: models[0] } : {}),
  });
  searchBlock = "\n## Búsqueda en internet con fuentes\n\n";
  for (const item of cases.filter((c) => !c.input.image).slice(0, 8)) {
    try {
      const r = await researchProduct(
        item.input,
        {
          search: [
            { engine: "tavily", apiKey: searchApiKey },
            ...(process.env.KEENABLE_API_KEY
              ? [{ engine: "keenable" as const, apiKey: process.env.KEENABLE_API_KEY }]
              : []),
          ],
          complete: (prompt) => completeText(providers, prompt, fetchImpl, 60_000),
        },
        fetchImpl,
        60_000,
      );
      searchBlock += `### ${item.input.title}\n\n- **Se buscó en internet:** ${r.searched ? "sí" : "no"} (consulta: «${r.query}»)\n- **Aviso:** ${r.note}\n`;
      searchBlock += r.facts.length
        ? r.facts.map((f) => `- ${f.text} [fuente ${f.source}]`).join("\n") + "\n"
        : "";
      searchBlock += `- **Fuentes:** ${r.sources.length ? r.sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})`).join(" · ") : "ninguna"}\n\n`;
    } catch (error) {
      searchBlock += `### ${item.input.title}\n\n- No disponible: ${String((error as Error).message).slice(0, 80)}\n\n`;
    }
    await sleep(1500);
  }
}

const done = rows.filter((r) => r.title);
const withErrors = done.filter((r) => hasErrors(r.issues));
const byRule = new Map<string, number>();
for (const row of done)
  for (const issue of row.issues)
    if (issue.severity === "error") byRule.set(issue.rule, (byRule.get(issue.rule) ?? 0) + 1);
let report = `# Informe del banco de pruebas de textos\n\nFecha: ${new Date().toISOString().slice(0, 16)} UTC · Productos: ${cases.length} · Modelos: ${[...new Set(rows.map((r) => r.model))].join(", ")}\n\n`;
report += `| Resultado | Cantidad |\n|---|---:|\n| Textos generados | ${done.length} |\n| Sin infracciones | ${done.length - withErrors.length} |\n| Con alguna infracción | ${withErrors.length} |\n| No generados (fallo del proveedor) | ${rows.length - done.length} |\n\n`;
if (byRule.size)
  report += `Infracciones más frecuentes: ${[...byRule]
    .sort((a, b) => b[1] - a[1])
    .map(([r, n]) => `${r} (${n})`)
    .join(", ")}.\n\n`;
for (const row of rows) {
  report += `## ${row.grupo} · ${row.id}${row.photo ? " (con foto)" : ""}\n\n`;
  report += `**Datos:** ${[row.input.title, row.input.brand && `marca ${row.input.brand}`, row.input.category && `tipo ${row.input.category}`, row.input.notes && `notas: ${row.input.notes}`].filter(Boolean).join(" · ")}\n\n`;
  if (!row.title) {
    report += `_No se generó:_ ${row.error}\n\n`;
    continue;
  }
  report += `**Título:** ${row.title}\n\n**Descripción:** ${row.description}\n\n`;
  report += row.issues.length
    ? row.issues
        .map((i) => `- ${i.severity === "error" ? "❌" : "⚠️"} ${i.rule}: ${i.detail}`)
        .join("\n") + "\n\n"
    : "- ✅ Sin infracciones\n\n";
  report += `_Modelo: ${row.model}_\n\n`;
}
report += searchBlock;
writeFileSync(out, report);
console.log(`Informe: ${out} · ${done.length - withErrors.length}/${done.length} sin infracciones`);
