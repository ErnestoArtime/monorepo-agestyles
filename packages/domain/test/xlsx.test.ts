import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { XlsxError, tableToCsv, xlsxToTable } from "../src/xlsx.ts";

/** Run with `node test/xlsx.test.ts` (Node 24 strips the types). */

/** A minimal .xlsx (zip) writer, enough to feed the reader the way Excel would. */
function zip(files: Record<string, string>, method: 0 | 8 = 8): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const header = (size: number) => new DataView(new ArrayBuffer(size));
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const raw = encoder.encode(content);
    const data = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const local = header(30);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, method, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const entry = header(46);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(10, method, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, raw.length, true);
    entry.setUint16(28, nameBytes.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directorySize = central.reduce((sum, part) => sum + part.length, 0);
  const end = header(22);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const workbook = `<workbook xmlns:r="x"><sheets><sheet name="Productos" sheetId="1" r:id="rId7"/></sheets></workbook>`;
const relations = `<Relationships><Relationship Id="rId7" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
const strings = `<sst><si><t>sku</t></si><si><t>titulo</t></si><si><t>descripcion</t></si>
<si><r><t>Camisa </t></r><r><t>de lino</t></r></si><si><t>Tom &amp; Jerry &lt;3 &#241;</t></si><si><t xml:space="preserve"> con espacios </t></si></sst>`;
const sheet = `<worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>CAM-001</t></is></c><c r="B2" t="s"><v>3</v></c><c r="D2"><v>15.5</v></c></row>
<row r="4"><c r="A4"><v>0042</v></c><c r="B4" t="s"><v>4</v></c><c r="C4" t="s"><v>5</v></c><c r="E4" t="b"><v>1</v></c></row>
<row r="6"><c r="A6"/></row></sheetData></worksheet>`;
const expected = [
  ["sku", "titulo", "descripcion"],
  ["CAM-001", "Camisa de lino", "", "15.5"],
  [],
  ["0042", "Tom & Jerry <3 ñ", "con espacios", "", "VERDADERO"],
];
const files = {
  "xl/workbook.xml": workbook,
  "xl/_rels/workbook.xml.rels": relations,
  "xl/sharedStrings.xml": strings,
  "xl/worksheets/sheet1.xml": sheet,
};

// Deflated and stored entries are both read; sparse cells, rich text, entities and the
// trailing empty row are handled.
assert.deepEqual(await xlsxToTable(zip(files, 8)), expected);
assert.deepEqual(await xlsxToTable(zip(files, 0)), expected);

// The first sheet in the workbook wins, wherever its file is.
assert.deepEqual(
  await xlsxToTable(
    zip({
      "xl/workbook.xml": `<workbook xmlns:r="x"><sheets><sheet name="A" r:id="rId1"/><sheet name="B" r:id="rId2"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId2" Target="worksheets/sheet1.xml"/><Relationship Id="rId1" Target="worksheets/sheet2.xml"/></Relationships>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>segunda</t></is></c></row></sheetData></worksheet>`,
      "xl/worksheets/sheet2.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>primera</t></is></c></row></sheetData></worksheet>`,
    }),
  ),
  [["primera"]],
);

// Not an Excel file, or without a sheet: a clear error in Spanish.
await assert.rejects(() => xlsxToTable(new TextEncoder().encode("sku;titulo")), XlsxError);
await assert.rejects(
  () => xlsxToTable(zip({ "xl/sharedStrings.xml": strings })),
  (error: unknown) => error instanceof XlsxError && /hoja/.test(error.message),
);

// Limits: a sheet claiming a row or column far away is refused instead of allocating it.
await assert.rejects(
  () =>
    xlsxToTable(
      zip({
        ...files,
        "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="999999"><c r="A999999"><v>1</v></c></row></sheetData></worksheet>`,
      }),
    ),
  /filas/,
);
await assert.rejects(
  () =>
    xlsxToTable(
      zip({
        ...files,
        "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="ZZZ1"><v>1</v></c></row></sheetData></worksheet>`,
      }),
    ),
  /columnas/,
);

// To CSV: `;` separated, quoted where needed, rectangular.
assert.equal(tableToCsv([["a", 'b "x"', "c;d"], ["1"], []]), 'a;"b ""x""";"c;d"\n1;;\n;;');

console.log("xlsx: ok");
