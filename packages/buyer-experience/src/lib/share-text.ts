import { Platform, Share } from "react-native";

/** Shares a text with the device's sheet; in a browser without one it is copied: «copied». */
export async function shareText(title: string, text: string): Promise<"copied" | "shared"> {
  if (Platform.OS !== "web") {
    await Share.share({ title, message: text });
    return "shared";
  }
  if (navigator.share) {
    await navigator
      .share({ title, text })
      // Closing the sheet is not an error.
      .catch((error: Error) => {
        if (error.name !== "AbortError") throw error;
      });
    return "shared";
  }
  await navigator.clipboard.writeText(text);
  return "copied";
}
