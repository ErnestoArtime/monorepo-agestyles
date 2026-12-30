import { strToU8, zipSync } from "fflate";
import type { Fact } from "./inventory-analysis";

export type ExportRow = { title: string; item: { sku?: string }; fact: Fact };
const xml = (s: string) =>
  s
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
function links(type: string, target: string) {
  return strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`,
  );
}
// Inline strings keep SKU zeros intact and never interpret user text as formulas.
export function inventoryWorkbook(rows: ExportRow[], prices: boolean) {
  const table = [
    [
      "Artículo",
      "SKU",
      "Tipo",
      "Talla",
      "Marca",
      "Color",
      "Categoría",
      "Almacén",
      "Publicación",
      "Stock",
      "Físicas",
      "Reservadas",
      "Disponibles",
      "Movimientos manuales (30 días)",
      ...(prices ? ["Precio USD", "Valor físico USD"] : []),
    ],
    ...rows.map(({ title, item, fact: f }) => [
      title,
      item.sku ?? "",
      f.kind,
      f.size,
      f.brand,
      f.color,
      f.category,
      f.warehouse,
      f.status,
      f.quality,
      f.physical,
      f.reserved,
      f.available,
      f.activity,
      ...(prices
        ? [
            f.price,
            f.price === null || f.physical === null
              ? null
              : (Math.round(f.price * 100) * f.physical) / 100,
          ]
        : []),
    ]),
  ];
  const data = table
    .map(
      (row, i) =>
        `<row r="${i + 1}">${row
          .map((v, j) => {
            const ref = String.fromCharCode(65 + j) + (i + 1);
            return v == null
              ? ""
              : typeof v === "number"
                ? `<c r="${ref}"><v>${v}</v></c>`
                : `<c r="${ref}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  return zipSync(
    {
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      ),
      "_rels/.rels": links("officeDocument", "xl/workbook.xml"),
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="${spreadsheet}" xmlns:r="${rel}"><sheets><sheet name="Inventario" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": links("worksheet", "worksheets/sheet1.xml"),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="44" customWidth="1"/><col min="2" max="16" width="20" customWidth="1"/></cols><sheetData>${data}</sheetData><autoFilter ref="A1:${prices ? "P" : "N"}${table.length}"/></worksheet>`,
      ),
    },
    { level: 1 },
  );
}
