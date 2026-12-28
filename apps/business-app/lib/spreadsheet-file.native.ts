import { tableToCsv, xlsxToTable } from "@agestyles/api-client/xlsx";
import { File } from "expo-file-system";
import { MAX_SPREADSHEET_BYTES, type PickedSpreadsheet } from "./spreadsheet";

export type { PickedSpreadsheet };

/**
 * Opens the phone's own file chooser (AG-209); null if the person closes it. The provider may
 * hide the extension, so an Excel file is recognised by its first bytes.
 */
export async function pickSpreadsheet(): Promise<PickedSpreadsheet | null> {
  let picked: Awaited<ReturnType<typeof File.pickFileAsync>>;
  try {
    picked = await File.pickFileAsync(undefined, "*/*");
  } catch {
    // The chooser rejects when it is closed without choosing.
    return null;
  }
  const chosen = Array.isArray(picked) ? picked[0] : picked;
  if (!chosen) return null;
  const file = new File(chosen.uri);
  const bytes = await file.bytes().catch(() => {
    throw new Error("No se pudo leer el archivo. Cópialo al teléfono y vuelve a elegirlo.");
  });
  if (bytes.length > MAX_SPREADSHEET_BYTES) throw new Error("El archivo supera los 5 MB.");
  const name =
    decodeURIComponent(file.name || "archivo")
      .split("/")
      .pop() ?? "archivo";
  if (bytes[0] === 0x50 && bytes[1] === 0x4b)
    return { name, text: tableToCsv(await xlsxToTable(bytes)) };
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
    throw new Error(
      "Guarda el archivo como «Libro de Excel (.xlsx)» o como CSV y vuelve a elegirlo.",
    );
  if (bytes.subarray(0, 2000).includes(0))
    throw new Error("Ese archivo no es una hoja de cálculo. Elige un Excel (.xlsx) o un CSV.");
  return { name, text: new TextDecoder().decode(bytes) };
}
