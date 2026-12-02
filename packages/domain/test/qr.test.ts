import assert from "node:assert/strict";
import { QrTooLongError, qrMatrix } from "../src/qr.ts";

/** Run with `node test/qr.test.ts` (Node 24 strips the types). */

const draw = (matrix: boolean[][]) =>
  matrix.map((row) => row.map((dark) => (dark ? "1" : "0")).join(""));

// Same modules as an independent encoder (byte mode, level M) for the same text and mask.
const EXPECTED_AGESTYLES_MASK_3 = [
  "111111101110001111111",
  "100000101111101000001",
  "101110100101001011101",
  "101110101011101011101",
  "101110100001001011101",
  "100000100001101000001",
  "111111101010101111111",
  "000000001001100000000",
  "101101110011101001011",
  "011111000011110111101",
  "000101110101011100111",
  "110010011111000011000",
  "101110111110111010000",
  "000000001011001010001",
  "111111101101101111000",
  "100000101010000001110",
  "101110100110101010000",
  "101110101111001100010",
  "101110101100101001000",
  "100000100000010000001",
  "111111101000010111100",
];
assert.deepEqual(draw(qrMatrix("AgeStyles", 3)), EXPECTED_AGESTYLES_MASK_3);

// Size grows with the text: 21 modules for version 1, 4 more per version.
assert.equal(qrMatrix("A").length, 21);
assert.equal(qrMatrix("https://catalogo.eav-labs.com/tiendas/moda-malecon").length, 33);
assert.equal(qrMatrix("x".repeat(213)).length, 57, "the longest text of version 10");

// Without a forced mask it picks one of the eight valid ones.
const auto = draw(qrMatrix("AgeStyles"));
assert.ok(
  Array.from({ length: 8 }, (_, mask) => draw(qrMatrix("AgeStyles", mask))).some(
    (candidate) => candidate.join() === auto.join(),
  ),
);

// Every code has the three finder patterns and the always-dark module.
for (const text of ["A", "https://catalogo.eav-labs.com/tiendas/x"]) {
  const rows = draw(qrMatrix(text));
  const size = rows.length;
  for (const [x, y] of [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ] as const) {
    assert.equal(rows[y]!.slice(x, x + 7), "1111111");
    assert.equal(rows[y + 3]!.slice(x, x + 7), "1011101");
    assert.equal(rows[y + 6]!.slice(x, x + 7), "1111111");
  }
  assert.equal(rows[size - 8]![8], "1");
}

// Accents and symbols are encoded as UTF-8, and a text that does not fit is refused clearly.
assert.ok(qrMatrix("Peluquería Ñandú ✓").length >= 21);
assert.throws(() => qrMatrix("x".repeat(214)), QrTooLongError);

console.log("qr: ok");
