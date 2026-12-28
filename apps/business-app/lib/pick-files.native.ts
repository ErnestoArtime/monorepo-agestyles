import { File } from "expo-file-system";
import type { PickedFile } from "./pick-files";

export type { PickedFile };

/** Opens the phone's own file chooser, one file at a time; empty if the person closes it. */
export async function pickFiles(_accept?: string, _multiple?: boolean): Promise<PickedFile[]> {
  let picked: Awaited<ReturnType<typeof File.pickFileAsync>>;
  try {
    picked = await File.pickFileAsync(undefined, "*/*");
  } catch {
    // The chooser rejects when it is closed without choosing.
    return [];
  }
  return [picked].flat().map(({ uri }) => {
    const file = new File(uri);
    return {
      name:
        decodeURIComponent(file.name || "archivo")
          .split("/")
          .pop() || "archivo",
      size: file.size,
      bytes: () =>
        file.bytes().catch(() => {
          throw new Error("No se pudo leer el archivo. Cópialo al teléfono y vuelve a elegirlo.");
        }),
    };
  });
}
