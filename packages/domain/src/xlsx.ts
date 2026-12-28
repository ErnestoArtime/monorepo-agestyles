/**
 * AG-80: reads the first sheet of an Excel file (.xlsx) so a store can import its catalog from
 * the spreadsheet it already has. An .xlsx is a zip of XML files: this reads just what a table
 * needs (the sheet and its shared strings) with the platform's own inflate, so no library is
 * required. It reads values only: no formulas, styles, macros or links are run or followed.
 */

import { inflateRaw } from "@agestyles/domain/inflate";

export class XlsxError extends Error {}

const MAX_ENTRIES = 2000;
const MAX_UNCOMPRESSED = 20 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_COLUMNS = 200;

type Entry = { method: number; size: number; compressed: number; offset: number };

const u16 = (view: DataView, at: number) => view.getUint16(at, true);
const u32 = (view: DataView, at: number) => view.getUint32(at, true);

function readDirectory(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) {
    if (u32(view, at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new XlsxError("El archivo no es un Excel (.xlsx) válido.");
  const count = u16(view, end + 10);
  let at = u32(view, end + 16);
  if (count > MAX_ENTRIES) throw new XlsxError("El archivo de Excel tiene demasiados elementos.");
  const entries = new Map<string, Entry>();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || u32(view, at) !== 0x02014b50) {
      throw new XlsxError("El archivo no es un Excel (.xlsx) válido.");
    }
    const nameLength = u16(view, at + 28);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      method: u16(view, at + 10),
      compressed: u32(view, at + 20),
      size: u32(view, at + 24),
      offset: u32(view, at + 42),
    });
    at += 46 + nameLength + u16(view, at + 30) + u16(view, at + 32);
  }
  return entries;
}

async function read(bytes: Uint8Array, entry: Entry): Promise<string> {
  if (entry.size > MAX_UNCOMPRESSED)
    throw new XlsxError("El archivo de Excel es demasiado grande.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.offset + 30 > bytes.length || u32(view, entry.offset) !== 0x04034b50) {
    throw new XlsxError("El archivo no es un Excel (.xlsx) válido.");
  }
  const start = entry.offset + 30 + u16(view, entry.offset + 26) + u16(view, entry.offset + 28);
  const raw = bytes.subarray(start, start + entry.compressed);
  if (entry.method === 0) return new TextDecoder().decode(raw);
  if (entry.method !== 8)
    throw new XlsxError("El archivo de Excel usa una compresión no admitida.");
  // Hermes (the phone app) has no stream decompression.
  if (typeof DecompressionStream === "undefined") {
    try {
      return new TextDecoder().decode(inflateRaw(raw, MAX_UNCOMPRESSED));
    } catch {
      throw new XlsxError("El archivo de Excel está dañado o es demasiado grande.");
    }
  }
  const stream = new Blob([raw.slice()])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  const buffer = await new Response(stream).arrayBuffer();
  if (buffer.byteLength > MAX_UNCOMPRESSED) {
    throw new XlsxError("El archivo de Excel es demasiado grande.");
  }
  return new TextDecoder().decode(buffer);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? "";
    const point =
      code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff
      ? String.fromCodePoint(point)
      : "";
  });
}

/** The text of every `<t>` inside one XML fragment (rich text runs are joined). */
function textOf(fragment: string): string {
  const withoutPhonetics = fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let text = "";
  for (const match of withoutPhonetics.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) {
    text += unescapeXml(match[1] ?? "");
  }
  return text;
}

function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((match) =>
    textOf(match[1] ?? ""),
  );
}

/** «B» → 1, «AA» → 26. */
function columnIndex(letters: string): number {
  let index = 0;
  for (const letter of letters.toUpperCase()) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
}

/** Which XML part holds the first sheet, following the workbook and its relationships. */
async function firstSheetPath(
  bytes: Uint8Array,
  entries: Map<string, Entry>,
): Promise<string | null> {
  const workbook = entries.get("xl/workbook.xml");
  const relations = entries.get("xl/_rels/workbook.xml.rels");
  if (workbook && relations) {
    const sheet = /<sheet\b[^>]*>/.exec(await read(bytes, workbook))?.[0];
    const id = sheet ? attribute(sheet, "r:id") : undefined;
    if (id) {
      for (const match of (await read(bytes, relations)).matchAll(/<Relationship\b[^>]*>/g)) {
        if (attribute(match[0], "Id") === id) {
          const target = attribute(match[0], "Target");
          if (target) return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
        }
      }
    }
  }
  return entries.has("xl/worksheets/sheet1.xml") ? "xl/worksheets/sheet1.xml" : null;
}

/** The first sheet as rows of text; empty cells are `""` and trailing empty rows are dropped. */
export async function xlsxToTable(data: Uint8Array): Promise<string[][]> {
  const entries = readDirectory(data);
  const path = await firstSheetPath(data, entries);
  const sheet = path ? entries.get(path) : undefined;
  if (!sheet) throw new XlsxError("No se encontró ninguna hoja en el archivo de Excel.");
  const stringsEntry = entries.get("xl/sharedStrings.xml");
  const strings = stringsEntry ? sharedStrings(await read(data, stringsEntry)) : [];
  const xml = await read(data, sheet);

  const rows: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const number = Number(attribute(rowMatch[1] ?? "", "r") ?? rows.length + 1);
    if (!Number.isInteger(number) || number < 1 || number > MAX_ROWS) {
      throw new XlsxError(`La hoja tiene más de ${MAX_ROWS} filas.`);
    }
    const cells: string[] = [];
    let next = 0;
    for (const cell of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const reference = /^([A-Za-z]+)\d+$/.exec(attribute(cell[1] ?? "", "r") ?? "");
      const at = reference ? columnIndex(reference[1]!) : next;
      if (at < 0 || at >= MAX_COLUMNS) throw new XlsxError("La hoja tiene demasiadas columnas.");
      const type = attribute(cell[1] ?? "", "t");
      const body = cell[2] ?? "";
      const value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let text = "";
      if (type === "s") text = strings[Number(value)] ?? "";
      else if (type === "inlineStr") text = textOf(body);
      else if (type === "b") text = value === "1" ? "VERDADERO" : "FALSO";
      else text = unescapeXml(value ?? "");
      while (cells.length < at) cells.push("");
      cells[at] = text.trim();
      next = at + 1;
    }
    while (rows.length < number - 1) rows.push([]);
    rows[number - 1] = cells;
  }
  while (rows.length && rows[rows.length - 1]!.every((cell) => !cell)) rows.pop();
  return rows;
}

/** A table as CSV text with `;` as separator (what Excel in Spanish writes), quoted as needed. */
export function tableToCsv(rows: readonly (readonly string[])[]): string {
  const width = Math.max(0, ...rows.map((row) => row.length));
  const quote = (value: string) =>
    /[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return rows
    .map((row) => Array.from({ length: width }, (_, index) => quote(row[index] ?? "")).join(";"))
    .join("\n");
}
