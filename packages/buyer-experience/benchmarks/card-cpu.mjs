import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
const baselineRoot = process.argv[2];
assert(baselineRoot, "usage: node card-cpu.mjs /path/to/baseline");
const base = await import(
  pathToFileURL(resolve(baselineRoot, "packages/buyer-experience/src/lib/card-variant-labels.ts"))
    .href
);
import * as next from "../src/lib/card-variant-labels.ts";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { mediaVariant } from "@agestyles/api-client/media";
import { cardImageUrls } from "../src/lib/card-image-urls.ts";
const cases = [
  ["XL", "M", "S", "S", "L", "Default"],
  ["46", "42", "40", "44", "45", "38", "39", "41", "43"],
  ["Azul / M", "Rojo / L", "Negro / S", "Verde / XL", "Blanco / M", "Beige / L"],
  ["Café 10", "Café 2", "Café 1", "Ámbar", "ámbar", "Verde", "Rojo", "Azul"],
  ["10,5", "9.5", "12", "10", "3", "9"],
  ["1 kg", "250 g", "500 g", "2 kg", "10 kg", "3 kg"],
  ["AZUL", "azul", "AÑIL", "Añil", "naranja", " default variant ", "Única"],
  ["azul 10", "azul 2", "azul 1", "amarillo", "rojo", "negro", "rosa", "marfil", "gris"],
  [null, 2, "", {}, "variante única"],
  null,
  [],
  undefined,
];
for (const input of cases) {
  assert.equal(next.cardVariantSummary(input), base.cardVariantSummary(input));
}
for (let mask = 0; mask < 1024; mask++) {
  const input = Array.from({ length: 10 }, (_, i) =>
    mask & (1 << i)
      ? ["Ámbar", "Café 10", "Café 2", "Negro", "M", "L", "44", "10,5", "Default", "Azul"][i]
      : null,
  );
  assert.equal(next.cardVariantSummary(input), base.cardVariantSummary(input));
}
const sample = (module, n) => {
  const t = performance.now();
  let hash = 0;
  for (let i = 0; i < n; i++)
    hash += (module.cardVariantSummary(cases[i % cases.length]) ?? "").length;
  return { ms: performance.now() - t, hash };
};
const stats = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return {
    p50: s[Math.ceil(s.length * 0.5) - 1],
    p95: s[Math.ceil(s.length * 0.95) - 1],
    raw: arr,
  };
};
const output = {
  node: process.version,
  source: "d8b7c9669d7860d86c6b91231fc893ba5f3672ab",
  cases: cases.length + 1024,
  results: [],
};
for (const n of [1000, 10000]) {
  for (let i = 0; i < 3; i++) {
    sample(base, n);
    sample(next, n);
  }
  const a = [],
    b = [];
  for (let i = 0; i < 15; i++) {
    const [x, y] = i % 2 ? [sample(next, n), sample(base, n)] : [sample(base, n), sample(next, n)];
    assert.equal(x.hash, y.hash);
    a.push(i % 2 ? y.ms : x.ms);
    b.push(i % 2 ? x.ms : y.ms);
  }
  output.results.push({ n, base: stats(a), candidate: stats(b) });
}

{
  const old = (thumbnail, images) =>
    [
      ...new Set(
        [thumbnail, ...(images ?? []).map((i) => i.url)]
          .map((url) => mediaVariant(url?.trim(), 400))
          .filter(Boolean),
      ),
    ].slice(0, 12);
  const own = (i) => `https://media.test/agestyles-product-media/123456-${i}.jpg`;
  const cards = Array.from({ length: 1000 }, (_, n) => ({
    thumbnail: n % 2 ? own(n) : null,
    images: Array.from({ length: [4, 12, 30][n % 3] }, (_, i) => ({
      url:
        i === 2
          ? null
          : i === 5
            ? "  "
            : i === 7
              ? own(n)
              : i % 3
                ? own(n * 100 + i)
                : ` https://img.test/${n}/${i}.png `,
    })),
  }));
  for (const c of cards)
    assert.deepEqual(cardImageUrls(c.thumbnail, c.images), old(c.thumbnail, c.images));
  const imageTest = (fn, rounds) => {
    const t = performance.now();
    let sum = 0;
    for (let i = 0; i < rounds; i++) for (const c of cards) sum += fn(c.thumbnail, c.images).length;
    return { ms: performance.now() - t, sum };
  };
  const imageStats = (a) => {
    const s = [...a].sort((a, b) => a - b);
    return {
      p50: s[Math.ceil(s.length * 0.5) - 1],
      p95: s[Math.ceil(s.length * 0.95) - 1],
      raw: a,
    };
  };
  for (let i = 0; i < 3; i++) {
    imageTest(old, 10);
    imageTest(cardImageUrls, 10);
  }
  const a = [],
    b = [];
  for (let i = 0; i < 15; i++) {
    const [x, y] =
      i % 2
        ? [imageTest(cardImageUrls, 10), imageTest(old, 10)]
        : [imageTest(old, 10), imageTest(cardImageUrls, 10)];
    assert.equal(x.sum, y.sum);
    a.push(i % 2 ? y.ms : x.ms);
    b.push(i % 2 ? x.ms : y.ms);
  }
  output.images = {
    n: 10000,
    parity: cards.length,
    baseline: imageStats(a),
    candidate: imageStats(b),
  };
}
console.log(JSON.stringify(output, null, 2));
