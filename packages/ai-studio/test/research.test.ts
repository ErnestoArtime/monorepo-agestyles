import assert from "node:assert/strict";
import {
  isGenericName,
  parseFacts,
  researchProduct,
  ResearchError,
  searchEngines,
  searchQuery,
} from "../src/research.ts";

const sources = [
  {
    title: "Ficha A",
    url: "https://a.com/x",
    snippet: "Plancha de vapor de 2200 W con depósito de 300 ml.",
  },
  { title: "Ficha B", url: "https://b.com/y", snippet: "Suela de cerámica." },
];

// Facts need an existing page, and their numbers must be in that page's text.
{
  const facts = parseFacts(
    JSON.stringify({
      facts: [
        { text: "Potencia de 2200 W.", source: 1 },
        { text: "Potencia de 3000 W.", source: 1 },
        { text: "Suela de cerámica.", source: 2 },
        { text: "Dato sin página real aquí.", source: 9 },
        { text: "Sin número de fuente", source: "1" },
      ],
    }),
    sources,
  );
  assert.deepEqual(facts, [
    { text: "Potencia de 2200 W.", source: 1 },
    { text: "Suela de cerámica.", source: 2 },
  ]);
}
assert.deepEqual(parseFacts("no es json", sources), []);
assert.equal(
  searchQuery({ title: " Plancha  X ", brand: "Acme", notes: "secreto del vendedor" }),
  "Acme Plancha X",
);
assert.equal(
  searchQuery({ title: "Samsung Galaxy A15", brand: "Samsung", category: "Teléfonos" }),
  "Samsung Galaxy A15 Teléfonos",
);

const tavily = {
  results: [
    {
      title: "Ficha A",
      url: "https://a.com/x",
      content: "Plancha de vapor de 2200 W con depósito de 300 ml.",
    },
    { title: "Malo", url: "javascript:alert(1)", content: "x" },
    { title: "Vacío", url: "https://c.com", content: "" },
  ],
};
const T = [{ engine: "tavily" as const, apiKey: "t" }];
const answer = (text: string | null) => async () => text;
const good = answer('{"facts":[{"text":"Potencia de 2200 W.","source":1}]}');
const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });

await assert.rejects(
  researchProduct({ title: "x" }, { search: [], complete: good }, async () => ok({})),
  (e: unknown) => e instanceof ResearchError && e.code === "not_configured",
);
await assert.rejects(
  researchProduct({ title: "x" }, { search: T, complete: good }, async () => ({
    ok: false,
    status: 500,
    json: async () => ({}),
  })),
  (e: unknown) => e instanceof ResearchError && e.code === "failed",
);
{
  const urls: string[] = [];
  const result = await researchProduct(
    { title: "Plancha X", brand: "Acme", notes: "no debe salir" },
    { search: T, complete: good },
    async (url, init) => {
      urls.push(url);
      assert.ok(!init.body.includes("no debe salir"));
      return ok(tavily);
    },
  );
  assert.equal(result.searched, true);
  assert.equal(result.query, "Acme Plancha X");
  assert.deepEqual(
    result.sources.map((s) => s.url),
    ["https://a.com/x"],
  );
  assert.deepEqual(result.facts, [{ text: "Potencia de 2200 W.", source: 1 }]);
  assert.deepEqual(urls, ["https://api.tavily.com/search"]);
}
// No pages → not presented as searched-with-results; the model is never called.
{
  let calls = 0;
  const result = await researchProduct({ title: "x" }, { search: T, complete: good }, async () => {
    calls++;
    return ok({ results: [] });
  });
  assert.equal(result.searched, false);
  assert.equal(calls, 1);
}
// Model down: the pages are still shown, with an honest note.
{
  const result = await researchProduct(
    { title: "x" },
    { search: T, complete: answer(null) },
    async () => ok(tavily),
  );
  assert.equal(result.searched, true);
  assert.equal(result.facts.length, 0);
  assert.equal(result.sources.length, 1);
}
// Backup engine: Tavily fails, Keenable answers.
{
  const urls: string[] = [];
  const both = [
    { engine: "tavily" as const, apiKey: "t" },
    { engine: "keenable" as const, apiKey: "k" },
  ];
  const result = await researchProduct(
    { title: "Plancha X", brand: "Acme" },
    { search: both, complete: good },
    async (url, init) => {
      urls.push(url);
      if (url.includes("tavily")) return { ok: false, status: 432, json: async () => ({}) };
      assert.equal(init.headers["x-api-key"], "k");
      return ok({
        results: [
          {
            title: "Ficha",
            url: "https://a.com/x",
            snippet: "Plancha de vapor de 2200 W con depósito de 300 ml.",
          },
        ],
      });
    },
  );
  assert.equal(result.searched, true);
  assert.equal(result.facts.length, 1);
  assert.equal(urls.length, 2);
  assert.ok(!/gen[eé]rico/.test(result.note));
}
// Tavily answers without pages → Keenable is tried too.
{
  let keenable = 0;
  await researchProduct(
    { title: "x" },
    {
      search: [
        { engine: "tavily", apiKey: "t" },
        { engine: "keenable", apiKey: "k" },
      ],
      complete: good,
    },
    async (url) => {
      if (url.includes("keenable")) keenable++;
      return ok({ results: [] });
    },
  );
  assert.equal(keenable, 1);
}
// A generic name gets a stronger warning.
{
  assert.equal(isGenericName({ title: "Pro Max" }), true);
  assert.equal(isGenericName({ title: "Pro Max", brand: "Apple" }), false);
  const result = await researchProduct(
    { title: "Plancha" },
    { search: T, complete: good },
    async () => ok(tavily),
  );
  assert.match(result.note, /genérico/);
}
assert.deepEqual(searchEngines({ TAVILY_API_KEY: " t ", KEENABLE_API_KEY: "k" }), [
  { engine: "keenable", apiKey: "k" },
  { engine: "tavily", apiKey: "t" },
]);
assert.deepEqual(searchEngines({ TAVILY_API_KEY: "t" }), [{ engine: "tavily", apiKey: "t" }]);
assert.deepEqual(searchEngines({}), []);
console.log("research: ok");
