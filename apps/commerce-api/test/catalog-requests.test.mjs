import assert from "node:assert/strict";
import test from "node:test";
import { ownSku, parsePrepare, priceInUsd, rowSku } from "../src/lib/catalog-prepare-rules.ts";
import {
  attachment,
  checkFile,
  detectFile,
  mergeLinks,
  parseDecision,
  parseLinks,
  parseRequest,
} from "../src/modules/catalog-requests/catalog-request-rules.ts";

const zip = (inside) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(inside)]);
const pdf = Buffer.from("%PDF-1.7\n...");

test("a file is what its content says, whatever its name", () => {
  const kind = (bytes, name) => detectFile(bytes, name)?.extension ?? null;
  assert.equal(kind(pdf, "lista.xlsx"), "pdf");
  assert.equal(kind(zip("xl/workbook.xml"), "sin nombre"), "xlsx");
  assert.equal(kind(zip("word/document.xml"), "a.docx"), "docx");
  assert.equal(kind(zip("xl/workbook.xml"), "todo.zip"), "zip");
  assert.equal(kind(Buffer.from("sku;titulo"), "a.csv"), "csv");
  assert.equal(kind(Buffer.from("sku;titulo"), "a.jpg"), null);
  assert.equal(kind(Buffer.from("MZ\0\0programa"), "a.csv"), null);
  assert.equal(kind(Buffer.from("<html>"), "a.html"), null);
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  assert.equal(kind(ole, "a.xls"), "xls");
  assert.equal(kind(ole, "a.msi"), null);
});

test("files keep a safe name and respect the limits", () => {
  assert.equal(checkFile(pdf, "../../etc/lista.exe", []).name, "lista.pdf");
  assert.equal(checkFile(pdf, "Catálogo‮ 2026.pdf", []).name, "Catálogo 2026.pdf");
  assert.equal(checkFile(pdf, undefined, []).name, "archivo.pdf");
  assert.throws(() => checkFile(Buffer.alloc(0), "a.csv", []), /vacío/);
  assert.throws(() => checkFile(Buffer.alloc(10 * 1024 * 1024 + 1), "a.pdf", []), /10 MB/);
  assert.throws(() => checkFile(pdf, "a.pdf", Array(10).fill({ size: 1 })), /10 archivos/);
  assert.throws(() => checkFile(pdf, "a.pdf", [{ size: 40 * 1024 * 1024 }]), /40 MB/);
  const header = attachment('Catálogo "A".pdf');
  assert.match(
    header,
    /^attachment; filename="Cat_logo _A_\.pdf"; filename\*=UTF-8''Cat%C3%A1logo/,
  );
});

test("only complete web links are accepted", () => {
  assert.deepEqual(parseLinks(["instagram.com/tienda", " https://a.cu/x ", "", "https://a.cu/x"]), [
    "https://instagram.com/tienda",
    "https://a.cu/x",
  ]);
  for (const bad of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "ftp://a.cu",
    "https://u:p@a.cu",
    "hola",
  ])
    assert.throws(() => parseLinks([bad]), /enlace válido/, bad);
  assert.throws(() =>
    mergeLinks(
      Array.from({ length: 10 }, (_, i) => `https://a.cu/${i}`),
      ["https://b.cu/"],
    ),
  );
  assert.throws(() => parseRequest({ links: ["a.cu"] }), /USD o en CUP/);
});

test("the administration explains what is missing or why it is refused", () => {
  assert.throws(() => parseDecision({ status: "needs_info" }, "received"), /falta/);
  assert.throws(() => parseDecision({ status: "rejected", message: " " }, "received"), /motivo/);
  assert.throws(() => parseDecision({ status: "canceled" }, "received"), /no es válido/);
  assert.throws(() => parseDecision({}, "received"), /mensaje/);
  assert.equal(parseDecision({ message: "Hola" }, "received").changed, false);
  assert.equal(parseDecision({ status: "ready" }, "preparing").changed, true);
});

test("a row always gets the same SKU, so a retry finds its product", () => {
  const row = { sku: "", title: "Camisa  Azul", variant: "" };
  assert.equal(rowSku("sel_1", row), rowSku("sel_1", { ...row, title: "camisa azul" }));
  assert.notEqual(rowSku("sel_1", row), rowSku("sel_2", row));
  assert.equal(rowSku("sel_1", { ...row, sku: "001" }), "001");
  assert.equal(ownSku("sel_01ABCDEF", "001"), "001-BCDEF");
});

test("prices are kept in USD and rows are checked", () => {
  assert.equal(priceInUsd(4500, "cup", 450), 10);
  assert.equal(priceInUsd(12.345, "usd", null), 12.35);
  assert.equal(priceInUsd(null, "cup", null), null);
  assert.equal(priceInUsd(1, "cup", 450), null);
  assert.throws(() => priceInUsd(10, "cup", null), /tasa/);
  const row = { sku: "", title: "A", description: "", variant: "", price: 1, stock: 2 };
  assert.equal(parsePrepare({ currency: "usd", rows: [row] }).rows.length, 1);
  for (const bad of [{ price: -1 }, { stock: 1.5 }, { title: " " }, { status: "published" }])
    assert.throws(() => parsePrepare({ currency: "usd", rows: [{ ...row, ...bad }] }));
  assert.throws(() => parsePrepare({ currency: "usd", rows: Array(21).fill(row) }));
});
