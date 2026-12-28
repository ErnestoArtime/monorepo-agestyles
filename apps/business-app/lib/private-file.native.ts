import * as fs from "expo-file-system/legacy";
import { Platform } from "react-native";
import type { PrivateFile } from "./private-file";

export type { PrivateFile };

/** Keeps a private copy on the phone only while `task` needs it. */
async function withCopy<T>({ url, headers }: PrivateFile, name: string, task: (uri: string) => T) {
  const uri = `${fs.cacheDirectory}${Date.now()}-${name.replace(/[^\w.-]+/g, "_")}`;
  try {
    const { status } = await fs.downloadAsync(url, uri, { headers });
    if (status !== 200) throw new Error("No se pudo descargar el archivo.");
    return await task(uri);
  } finally {
    await fs.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}

export const readPrivateFile = (file: PrivateFile, name: string) =>
  withCopy(file, name, async (uri) => {
    const { File } = await import("expo-file-system");
    return new File(uri).bytes();
  });

/** Android asks for the folder, iOS opens its own sheet; null if the person closes it. */
export const savePrivateFile = (file: PrivateFile, name: string, mime: string) =>
  withCopy(file, name, async (uri) => {
    if (Platform.OS !== "android") {
      const sharing = await import("expo-sharing");
      await sharing.shareAsync(uri, { mimeType: mime, dialogTitle: "Guardar en Archivos" });
      return null;
    }
    const storage = fs.StorageAccessFramework;
    const folder = await storage.requestDirectoryPermissionsAsync();
    if (!folder.granted) return null;
    const target = await storage.createFileAsync(folder.directoryUri, name, mime);
    const encoding = fs.EncodingType.Base64;
    await fs.writeAsStringAsync(target, await fs.readAsStringAsync(uri, { encoding }), {
      encoding,
    });
    return "Archivo guardado.";
  });
