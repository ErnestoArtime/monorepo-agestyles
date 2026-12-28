import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import type { ImagePickerAsset } from "expo-image-picker";
import { Platform } from "react-native";

/** Longest side after on-device resizing: sharp on phones and catalog pages, light to upload. */
const MAX_EDGE = 1600;

/** Resizes and compresses a chosen photo on the device, before uploading it. */
export async function preparePhoto(asset: ImagePickerAsset): Promise<string> {
  const longest = Math.max(asset.width, asset.height);
  const resize = asset.width >= asset.height ? { width: MAX_EDGE } : { height: MAX_EDGE };
  const result = await manipulateAsync(asset.uri, longest > MAX_EDGE ? [{ resize }] : [], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });
  return result.uri;
}

/** The multipart body `/vendor/uploads` expects with one prepared photo. */
export async function photoForm(uri: string): Promise<FormData> {
  const form = new FormData();
  const name = `producto-${Date.now()}.jpg`;
  if (Platform.OS === "web") form.append("files", await (await fetch(uri)).blob(), name);
  else form.append("files", { uri, name, type: "image/jpeg" } as unknown as Blob);
  return form;
}
