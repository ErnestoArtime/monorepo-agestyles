import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCatalogCsv,
  parsePrepareCsv,
  parsePrice,
  parseStock,
  prepareBatches,
} from "../lib/catalog-csv.ts";

test("prices as stores write them; an ambiguous one is not guessed", () => {
  for (const [raw, value] of [
    ["", null],
    ["12", 12],
    ["12.5", 12.5],
    ["$ 12,50", 12.5],
    ["1.250,50 CUP", 1250.5],
    ["1,250.50 USD", 1250.5],
    ["1.250.000", 1250000],
    ["12.4999999", 12.5],
    ["0.125", 0.13],
    ["1.250", "invalid"],
    ["1,250", "invalid"],
    ["consultar", "invalid"],
    ["-5", "invalid"],
    ["0", "invalid"],
  ])
    assert.equal(parsePrice(raw), value, raw);
  assert.equal(parseStock("7.0"), 7);
  assert.equal(parseStock(""), null);
  assert.equal(parseStock("2.5"), "invalid");
});

test("a store's list needs a name, not a SKU", () => {
  const { rows, errors } = parsePrepareCsv(
    "Código;Nombre;Precio;Cantidad\nA1;Camisa;12,50;3\n;Gorra;;\n;Gorra;1;1\n;;5;1\nB;Vaso;caro;1",
  );
  assert.deepEqual(
    rows.map(({ sku, title, price, stock }) => [sku, title, price, stock]),
    [
      ["A1", "Camisa", 12.5, 3],
      ["", "Gorra", null, null],
      ["B", "Vaso", null, 1],
    ],
  );
  assert.equal(errors.length, 3);
  assert.match(parsePrepareCsv("a;b\n1;2").errors[0], /nombre/);
});

test("the store's own importer reads the same columns as before", () => {
  const { rows, errors } = parseCatalogCsv("sku;titulo;nombre\nA;Camisa;otra");
  assert.deepEqual(errors, []);
  assert.equal(rows[0].title, "Camisa");
  assert.match(parseCatalogCsv("titulo\nCamisa").errors[0], /SKU/);
});

test("batches fit one request", () => {
  assert.deepEqual(
    prepareBatches(Array(23).fill({ a: 1 })).map((batch) => batch.length),
    [10, 10, 3],
  );
  assert.equal(prepareBatches(Array(4).fill("x".repeat(9000))).length, 4);
});

test("rows read by AI keep one currency and never take a price for another", async () => {
  const { readingRows } = await import("../lib/catalog-csv.ts");
  const row = (titulo, precio, moneda, aviso = "") => ({
    sku: titulo,
    titulo,
    descripcion: "",
    variante: "",
    precio,
    moneda,
    aviso,
  });
  const read = readingRows(
    {
      truncated: false,
      rows: [
        row("Café", 1200, "CUP"),
        row("Arroz", 600, "CUP"),
        row("Reloj", 25, "USD"),
        row("Vela", null, null, "Sin precio legible."),
        row("Jabón", 300, null),
      ],
    },
    "usd",
  );
  assert.equal(read.currency, "cup");
  assert.deepEqual(
    read.rows.map(({ price }) => price),
    [1200, 600, null, null, 300],
  );
  assert.match(read.warnings.get(3), /otra moneda: 25 USD/);
  assert.equal(read.warnings.get(4), "Sin precio legible.");
  assert.equal(readingRows({ truncated: false, rows: [] }, "usd").currency, "usd");
});
