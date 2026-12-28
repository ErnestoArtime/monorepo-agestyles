import { tableToCsv, xlsxToTable, XlsxError } from "@agestyles/api-client/xlsx";
import { MAX_SPREADSHEET_BYTES, type PickedSpreadsheet } from "./spreadsheet";

/**
 * Choosing and saving spreadsheet files from the browser (the phone has its own file, `.native`).
 * An Excel file (.xlsx) is turned into the same `;` CSV text the importer already reads, so the
 * rules and the preview are the same whatever the file was.
 */
export type { PickedSpreadsheet };

/** Opens the browser's file chooser; null if the person closes it without choosing. */
export function pickSpreadsheet(): Promise<PickedSpreadsheet | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept =
      ".xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        if (file.size > MAX_SPREADSHEET_BYTES) throw new Error("El archivo supera los 5 MB.");
        if (/\.xls$/i.test(file.name)) {
          throw new Error(
            "Guarda el archivo como «Libro de Excel (.xlsx)» o como CSV y vuelve a elegirlo.",
          );
        }
        if (/\.xlsx$/i.test(file.name)) {
          const table = await xlsxToTable(new Uint8Array(await file.arrayBuffer()));
          resolve({ name: file.name, text: tableToCsv(table) });
        } else {
          resolve({ name: file.name, text: await file.text() });
        }
      } catch (error) {
        reject(
          error instanceof XlsxError || error instanceof Error
            ? error
            : new Error("No se pudo leer el archivo."),
        );
      }
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
