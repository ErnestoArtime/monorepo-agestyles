import { tableToCsv, xlsxToTable } from "@agestyles/api-client/xlsx";

export const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;

export type PickedSpreadsheet = { name: string; text: string };

/**
 * The table of an Excel (.xlsx) or CSV file as CSV text, so the rules and the preview are the
 * same whatever the file was. It is told apart by its first bytes: the name may hide it.
 */
export async function spreadsheetText(bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_SPREADSHEET_BYTES) throw new Error("El archivo supera los 5 MB.");
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return tableToCsv(await xlsxToTable(bytes));
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
    throw new Error(
      "Guarda el archivo como «Libro de Excel (.xlsx)» o como CSV y vuelve a elegirlo.",
    );
  if (bytes.subarray(0, 2000).includes(0))
    throw new Error("Ese archivo no es una hoja de cálculo. Elige un Excel (.xlsx) o un CSV.");
  return new TextDecoder().decode(bytes);
}
