import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MODULE_KEYS } from "../../../packages/domain/src/plans.ts";

const read = (file) => readFileSync(new URL(`../public/${file}`, import.meta.url), "utf8");

test("the public page names every plan module", () => {
  const labels = read("vender/vender.js").match(/LABELS = \{([\s\S]*?)\n {2}\}/)[1];
  assert.deepEqual(
    [...labels.matchAll(/^\s+(\w+):/gm)].map(([, key]) => key).sort(),
    // «pos» is a pilot that no store can use yet, so the page does not promise it.
    MODULE_KEYS.filter((key) => key !== "pos").sort(),
  );
});

test("the build finds where to write the API settings, and the entry stays reachable", () => {
  const page = read("vender/index.html");
  assert.equal(page.split('data-api="" data-key=""').length, 2);
  assert.match(page, /href="\/entrada"/);
  assert.match(read("index.html"), /location\.replace\("\/vender\/"/);
});
