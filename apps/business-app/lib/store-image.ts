import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

export type StoreImage = "logo" | "banner";
/** Longest side after resizing: logos are small squares, covers are wide. */
const EDGE = { logo: 600, banner: 2000 } as const;

/** Chooses and prepares the logo or the cover of a store, ready to upload; null when cancelled. */
export async function pickStoreImage(kind: StoreImage, onPicked: () => void) {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 1,
    allowsEditing: Platform.OS !== "web",
    aspect: kind === "logo" ? [1, 1] : [16, 6],
  });
  if (picked.canceled || !picked.assets[0]) return null;
  const asset = picked.assets[0];
  onPicked();
  const edge = EDGE[kind];
  const longest = Math.max(asset.width, asset.height);
  const resize =
    longest > edge ? (asset.width >= asset.height ? { width: edge } : { height: edge }) : null;
  const photo = await manipulateAsync(asset.uri, resize ? [{ resize }] : [], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });
  const form = new FormData();
  const file = `${kind === "logo" ? "logo" : "portada"}-${Date.now()}.jpg`;
  if (Platform.OS === "web") form.append("files", await (await fetch(photo.uri)).blob(), file);
  else form.append("files", { uri: photo.uri, name: file, type: "image/jpeg" } as unknown as Blob);
  return form;
}
