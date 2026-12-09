import assert from "node:assert/strict";
import { parseFacts, researchProduct, ResearchError, searchQuery } from "../src/research.ts";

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
const answer = (text: string | null) => async () => text;
const good = answer('{"facts":[{"text":"Potencia de 2200 W.","source":1}]}');
const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });

await assert.rejects(
  researchProduct({ title: "x" }, { complete: good }, async () => ok({})),
  (e: unknown) => e instanceof ResearchError && e.code === "not_configured",
);
await assert.rejects(
  researchProduct({ title: "x" }, { searchApiKey: "t", complete: good }, async () => ({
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
    { searchApiKey: "t", complete: good },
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
  const result = await researchProduct(
    { title: "x" },
    { searchApiKey: "t", complete: good },
    async () => {
      calls++;
      return ok({ results: [] });
    },
  );
  assert.equal(result.searched, false);
  assert.equal(calls, 1);
}
// Model down: the pages are still shown, with an honest note.
{
  const result = await researchProduct(
    { title: "x" },
    { searchApiKey: "t", complete: answer(null) },
    async () => ok(tavily),
  );
  assert.equal(result.searched, true);
  assert.equal(result.facts.length, 0);
  assert.equal(result.sources.length, 1);
}
console.log("research: ok");
