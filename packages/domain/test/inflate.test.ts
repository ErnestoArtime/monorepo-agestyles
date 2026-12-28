import assert from "node:assert/strict";
import { constants, deflateRawSync } from "node:zlib";
import { inflateRaw } from "../src/inflate.ts";

const LIMIT = 5_000_000;
const text = Buffer.from("sku;título;precio\n".repeat(5000) + "Ñandú 🦩".repeat(300));
const noise = Buffer.from(Array.from({ length: 90_000 }, (_, i) => (i * i * 7 + (i >> 3)) & 255));
for (const data of [Buffer.alloc(0), Buffer.from("a"), text, noise])
  for (const options of [
    {},
    { level: 0 },
    { level: 9 },
    { strategy: constants.Z_FIXED },
    { strategy: constants.Z_HUFFMAN_ONLY },
  ])
    assert.deepEqual(Buffer.from(inflateRaw(deflateRawSync(data, options), LIMIT)), data);

assert.throws(() => inflateRaw(deflateRawSync(text), 1000), /too large/);
assert.throws(() => inflateRaw(deflateRawSync(text).subarray(0, 20), LIMIT));
console.log("PASS: descompresión sin apoyo del navegador");
