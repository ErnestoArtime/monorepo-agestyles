import { requireOptionalNativeModule } from "expo";
import { Platform, Share } from "react-native";

// Older binaries retain expo-sharing's single-photo path.
const android =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{
        share(names: string[], text: string): Promise<void>;
      }>("AgeStylesPriceShare")
    : null;

export type PricePhoto = { name: string; dataUrl: string };

export const SHARES_TOGETHER = Platform.OS === "web" || !!android;
export const SAVES_PHOTOS = Platform.OS !== "ios";

const base64 = ({ dataUrl }: PricePhoto) => dataUrl.slice(dataUrl.indexOf(",") + 1);

async function webFiles(photos: PricePhoto[]) {
  return Promise.all(
    photos.map(async ({ name, dataUrl }) => {
      const blob = await (await fetch(dataUrl)).blob();
      return new File([blob], name, { type: "image/jpeg" });
    }),
  );
}

/** Whether this browser can hand files over to WhatsApp; if not, they are downloaded. */
export function canShareFiles() {
  if (Platform.OS !== "web") return true;
  return Boolean(
    typeof navigator !== "undefined" &&
    navigator.canShare?.({ files: [new File([""], "foto.jpg", { type: "image/jpeg" })] }),
  );
}

export async function sharePhotos(photos: PricePhoto[], text: string) {
  if (Platform.OS === "web") {
    await navigator.share({ files: await webFiles(photos), text }).catch((cause) => {
      // Closing the share sheet is not an error.
      if ((cause as Error)?.name !== "AbortError") throw cause;
    });
    return;
  }
  const fs = await import("expo-file-system/legacy");
  if (android) {
    const dir = fs.cacheDirectory;
    if (!dir) throw Error("Falta almacenamiento temporal");
    const now = Date.now();
    const names = photos.map((_, i) => `age-photo-${now}-${i}.jpg`);
    try {
      for (const [i, photo] of photos.entries()) {
        await fs.writeAsStringAsync(dir + names[i], base64(photo), {
          encoding: fs.EncodingType.Base64,
        });
      }
      await android.share(names, text);
    } finally {
      setTimeout(() => {
        for (const name of names)
          void fs.deleteAsync(dir + name, { idempotent: true }).catch(() => undefined);
      }, 300000);
    }
    return;
  }
  const sharing = await import("expo-sharing");
  const [photo] = photos;
  if (!photo || !fs.cacheDirectory) return;
  const path = `${fs.cacheDirectory}${Date.now()}-${photo.name}`;
  await fs.writeAsStringAsync(path, base64(photo), { encoding: fs.EncodingType.Base64 });
  try {
    if (await sharing.isAvailableAsync())
      await sharing.shareAsync(path, { mimeType: "image/jpeg", dialogTitle: "Compartir foto" });
    else await Share.share({ url: path, message: "" });
  } finally {
    // Android recipients may read the attachment after the chooser closes.
    setTimeout(
      () => void fs.deleteAsync(path, { idempotent: true }).catch(() => undefined),
      300000,
    );
  }
}

/** False when the person closed the folder chooser. */
export async function savePhotos(photos: PricePhoto[]): Promise<boolean> {
  if (Platform.OS === "web") {
    for (const { name, dataUrl } of photos) {
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Browsers drop downloads that start in the same instant.
      await new Promise((done) => setTimeout(done, 250));
    }
    return true;
  }
  const fs = await import("expo-file-system/legacy");
  const storage = fs.StorageAccessFramework;
  const folder = await storage.requestDirectoryPermissionsAsync();
  if (!folder.granted) return false;
  for (const photo of photos) {
    const file = await storage.createFileAsync(folder.directoryUri, photo.name, "image/jpeg");
    await fs.writeAsStringAsync(file, base64(photo), { encoding: fs.EncodingType.Base64 });
  }
  return true;
}

export function photoFileName(title: string, index: number) {
  const name = title
    .normalize("NFD")
    .replace(/[^a-zA-Z0-9 ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase()
    .slice(0, 40);
  return `${String(index + 1).padStart(2, "0")}-${name || "producto"}.jpg`;
}
