import { Platform, Share } from "react-native";

export async function photoAction(url: string, action: "download" | "share") {
  if (!/^https?:\/\//i.test(url)) throw new Error("invalid media");
  const ext =
    url
      .split(/[?#]/)[0]
      .match(/\.(webp|png|jpe?g|avif)$/i)?.[1]
      .toLowerCase() ?? "jpg";
  const mime = "image/" + (ext === "jpg" ? "jpeg" : ext);
  const name = "agestyles-" + Date.now() + "." + ext;

  if (Platform.OS === "web") {
    // Older immutable image responses were cached without the Negocio CORS header.
    const asset = new URL(url);
    if (asset.pathname.startsWith("/agestyles-product-media/") && !asset.search) {
      asset.searchParams.set("download", "1");
    }
    const response = await fetch(asset.href).catch(() => null);
    const blob = response?.ok ? await response.blob() : null;
    if (action === "share") {
      const file = blob && new File([blob], name, { type: blob.type || mime });
      if (navigator.share) {
        await navigator.share(
          file && navigator.canShare?.({ files: [file] }) ? { files: [file] } : { url },
        );
      } else {
        await navigator.clipboard.writeText(url);
        return "Enlace de la foto copiado.";
      }
    } else {
      const link = document.createElement("a");
      link.href = blob ? URL.createObjectURL(blob) : url;
      link.download = name;
      link.target = "_blank";
      link.rel = "noopener";
      link.click();
      if (blob) setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      else return "Guarda la foto desde el navegador.";
    }
    return;
  }

  const fs = await import("expo-file-system/legacy");
  const path = fs.cacheDirectory + name;
  let shared = false;
  try {
    const { status } = await fs.downloadAsync(url, path);
    if (status !== 200) throw new Error("download failed");
    if (Platform.OS === "android" && action === "download") {
      const storage = fs.StorageAccessFramework;
      const folder = await storage.requestDirectoryPermissionsAsync();
      if (!folder.granted) return;
      const target = await storage.createFileAsync(folder.directoryUri, name, mime);
      const encoding = fs.EncodingType.Base64;
      await fs.writeAsStringAsync(target, await fs.readAsStringAsync(path, { encoding }), {
        encoding,
      });
      return "Foto guardada.";
    }
    const sharing = await import("expo-sharing").catch(() => null);
    if (sharing && (await sharing.isAvailableAsync())) {
      shared = true;
      await sharing.shareAsync(path, {
        mimeType: mime,
        dialogTitle: action === "share" ? "Compartir foto" : "Guardar en Archivos",
      });
    } else {
      await Share.share(Platform.OS === "ios" ? { url: path } : { message: url });
    }
  } finally {
    // Android recipients may read the attachment after the chooser closes.
    const clean = () => fs.deleteAsync(path, { idempotent: true }).catch(() => undefined);
    if (shared) setTimeout(clean, 300000);
    else await clean();
  }
}
