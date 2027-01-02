import { Platform } from "react-native";
import { inventoryWorkbook, type ExportRow } from "./inventory-workbook";

export async function shareInventory(rows: ExportRow[], prices: boolean) {
  const bytes = inventoryWorkbook(rows, prices);
  const name =
    (prices ? "inventario-" : "inventario-existencias-sin-precios-") +
    new Date().toISOString().slice(0, 10) +
    ".xlsx";
  const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return;
  }
  const sharing = await import("expo-sharing");
  if (!(await sharing.isAvailableAsync())) throw new Error("No se puede compartir el archivo.");
  const { File, Paths } = await import("expo-file-system");
  const file = new File(Paths.cache, Date.now() + "-" + name);
  file.create();
  file.write(bytes);
  try {
    await sharing.shareAsync(file.uri, {
      mimeType,
      UTI: "org.openxmlformats.spreadsheetml.sheet",
      dialogTitle: name,
    });
  } finally {
    setTimeout(() => {
      try {
        if (file.exists) file.delete();
      } catch {
        /* The cache may already be gone. */
      }
    }, 300000);
  }
}
