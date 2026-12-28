export const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;

export type PickedSpreadsheet = { name: string; text: string };

/** Saves text as a file in the browser's downloads (with a BOM so Excel reads the accents). */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
