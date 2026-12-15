import assert from "node:assert/strict";
import {
  AiStudioError,
  buildPrompt,
  completeText,
  describeProduct,
  monthStartUtc,
  parseDraft,
  providerChain,
} from "../src/draft.ts";

// Chain order and defaults follow the configured keys only.
assert.deepEqual(
  providerChain({ GROQ_API_KEY: "g", GEMINI_API_KEY: "x", OPENROUTER_API_KEY: " " }).map(
    (p) => `${p.name}:${p.model}`,
  ),
  [
    "gemini:gemini-flash-latest",
    "gemini:gemini-flash-lite-latest",
    "groq:meta-llama/llama-4-scout-17b-16e-instruct",
  ],
);
assert.equal(providerChain({}).length, 0);
// Several models of one provider, separated by commas; unsafe names are dropped.
assert.deepEqual(
  providerChain({ GEMINI_API_KEY: "x", AGESTYLES_AI_GEMINI_MODEL: "a-1, b-2 ,bad name" }).map(
    (p) => p.model,
  ),
  ["a-1", "b-2"],
);

assert.deepEqual(parseDraft('```json\n{"title":"Camiseta","description":"Negra."}\n```'), {
  title: "Camiseta",
  description: "Negra.",
});
assert.equal(parseDraft("sin json"), null);
assert.equal(parseDraft('{"title":"","description":"x"}'), null);

const prompt = buildPrompt({ title: "Camiseta", brand: "Nike", tone: "direct" }, true);
assert.match(prompt, /No inventes materiales/);
assert.match(prompt, /Marca: Nike/);
assert.match(prompt, /foto/);

const image = { mimeType: "image/jpeg", base64: "AAAA" };
const providers = providerChain({ GEMINI_API_KEY: "k1", GROQ_API_KEY: "k2" });

// Gemini fails with the photo, Groq answers with the photo.
{
  const calls: string[] = [];
  const result = await describeProduct(
    { title: "Camiseta", image },
    providers,
    async (url, init) => {
      calls.push(url);
      if (url.includes("googleapis")) return { ok: false, status: 429, json: async () => ({}) };
      assert.match(init.body, /data:image\/jpeg;base64,AAAA/);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: '{"title":"T","description":"D"}' } }],
        }),
      };
    },
  );
  assert.equal(result.provider, "groq");
  assert.equal(result.usedImage, true);
  assert.equal(calls.length, 3);
}

// Every provider rejects the photo: one text-only pass, then success from Gemini.
{
  let call = 0;
  const result = await describeProduct(
    { title: "Camiseta", image },
    providers,
    async (url, init) => {
      call += 1;
      if (call <= 3) return { ok: false, status: 400, json: async () => ({}) };
      assert.doesNotMatch(init.body, /inline_data/);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"title":"T","description":"D"}' }] } }],
        }),
      };
    },
  );
  assert.equal(result.provider, "gemini");
  assert.equal(result.usedImage, false);
  assert.equal(call, 4);
}

// The main Gemini model is overloaded (503): the lite one answers, no other provider is touched.
{
  const models: string[] = [];
  const result = await describeProduct({ title: "Camiseta" }, providers, async (url) => {
    models.push(url.match(/models\/([^:]+):/)?.[1] ?? "");
    if (models.length === 1) return { ok: false, status: 503, json: async () => ({}) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"title":"T","description":"D"}' }] } }],
      }),
    };
  });
  assert.equal(result.model, "gemini-flash-lite-latest");
  assert.deepEqual(models, ["gemini-flash-latest", "gemini-flash-lite-latest"]);
}

// No keys, bad input and total failure are explicit errors.
await assert.rejects(
  describeProduct({ title: "x" }, [], async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
  })),
  (e: unknown) => e instanceof AiStudioError && e.code === "not_configured",
);
await assert.rejects(
  describeProduct({ title: "  " }, providers, async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
  })),
  (e: unknown) => e instanceof AiStudioError && e.code === "invalid_input",
);
await assert.rejects(
  describeProduct({ title: "x" }, providers, async () => {
    throw new Error("offline");
  }),
  (e: unknown) =>
    e instanceof AiStudioError && e.code === "providers_failed" && e.attempts.length === 3,
);

// AG-127: a 429 from any provider marks the failure as a per-minute limit.
await assert.rejects(
  describeProduct({ title: "x" }, providers, async () => ({
    ok: false,
    status: 429,
    json: async () => ({}),
  })),
  (e: unknown) => e instanceof AiStudioError && e.rateLimited,
);
await assert.rejects(
  describeProduct({ title: "x" }, providers, async () => ({
    ok: false,
    status: 500,
    json: async () => ({}),
  })),
  (e: unknown) => e instanceof AiStudioError && e.code === "providers_failed" && !e.rateLimited,
);
assert.equal(new AiStudioError("x", "invalid_input", ["a:text:http_429"]).rateLimited, false);

// AG-127: NVIDIA and Cloudflare close the chain as text-only backups.
{
  const account = "0123456789abcdef0123456789abcdef";
  const all = providerChain({
    GEMINI_API_KEY: "g",
    NVIDIA_API_KEY: "n",
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_AI_TOKEN: "c",
  });
  assert.deepEqual(
    all.map((p) => p.name),
    ["gemini", "gemini", "nvidia", "nvidia", "cloudflare"],
  );
  assert.equal(all[all.length - 1]?.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.equal(all[all.length - 1]?.accountId, account);
  // Cloudflare needs both the token and a well-formed account id.
  assert.equal(providerChain({ CLOUDFLARE_AI_TOKEN: "c" }).length, 0);
  assert.equal(
    providerChain({ CLOUDFLARE_ACCOUNT_ID: "../evil", CLOUDFLARE_AI_TOKEN: "c" }).length,
    0,
  );

  // With a photo only providers that read images are called; the text pass reaches the backups.
  const urls: string[] = [];
  const bodies: string[] = [];
  const result = await describeProduct(
    { title: "Camiseta", image },
    providerChain({
      GEMINI_API_KEY: "g",
      NVIDIA_API_KEY: "n",
      CLOUDFLARE_ACCOUNT_ID: account,
      CLOUDFLARE_AI_TOKEN: "c",
    }),
    async (url, init) => {
      urls.push(url);
      bodies.push(init.body);
      if (url.includes("cloudflare")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ result: { response: '{"title":"T","description":"D"}' } }),
        };
      }
      return { ok: false, status: 503, json: async () => ({}) };
    },
  );
  assert.equal(result.provider, "cloudflare");
  assert.equal(result.usedImage, false);
  // Photo pass: the two Gemini models only. Text pass: Gemini x2, NVIDIA x2, then Cloudflare.
  assert.deepEqual(
    urls.map((u) => new URL(u).hostname),
    [
      "generativelanguage.googleapis.com",
      "generativelanguage.googleapis.com",
      "generativelanguage.googleapis.com",
      "generativelanguage.googleapis.com",
      "integrate.api.nvidia.com",
      "integrate.api.nvidia.com",
      "api.cloudflare.com",
    ],
  );
  assert.equal(
    urls[urls.length - 1],
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast`,
  );
  assert.match(bodies[4], /"enable_thinking":false/);
  assert.doesNotMatch(bodies[bodies.length - 1]!, /image_url|inline_data/);
}

// The backups also answer plain-text requests (specifications, research).
{
  const reply = await completeText(providerChain({ NVIDIA_API_KEY: "n" }), "hola", async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: "ok" } }] }),
  }));
  assert.equal(reply, "ok");
}

assert.equal(
  monthStartUtc(new Date("2026-11-18T23:00:00-05:00")).toISOString(),
  "2026-11-01T00:00:00.000Z",
);
console.log("ai-studio: ok");
