import { tableToCsv, xlsxToTable, XlsxError } from "@agestyles/api-client/xlsx";

/**
 * Choosing and saving spreadsheet files from the browser (the phone app pastes the text instead).
 * An Excel file (.xlsx) is turned into the same `;` CSV text the importer already reads, so the
 * rules and the preview are the same whatever the file was.
 */
const MAX_BYTES = 5 * 1024 * 1024;

export type PickedSpreadsheet = { name: string; text: string };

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
        if (file.size > MAX_BYTES) throw new Error("El archivo supera los 5 MB.");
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

/** Saves text as a file in the browser's downloads (with a BOM so Excel reads the accents). */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
