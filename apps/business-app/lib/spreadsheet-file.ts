import { pickFiles } from "./pick-files";
import { spreadsheetText, type PickedSpreadsheet } from "./spreadsheet";

export type { PickedSpreadsheet };

const ACCEPT =
  ".xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Opens the browser's file chooser; null if the person closes it without choosing. */
export async function pickSpreadsheet(): Promise<PickedSpreadsheet | null> {
  const [file] = await pickFiles(ACCEPT, false);
  return file ? { name: file.name, text: await spreadsheetText(await file.bytes()) } : null;
}
