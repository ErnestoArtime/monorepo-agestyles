import { Alert, Platform } from "react-native";

/**
 * Asks before a destructive action and resolves with the answer. `Alert.alert` does nothing on
 * the web, so the browser's own confirmation is used there.
 */
export function confirmAction(message: string, confirmLabel = "Sí, continuar"): Promise<boolean> {
  if (Platform.OS === "web")
    return Promise.resolve(typeof window === "undefined" || window.confirm(message));
  return new Promise((resolve) =>
    Alert.alert("Confirmar", message, [
      { text: "Cancelar", style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: "destructive", onPress: () => resolve(true) },
    ]),
  );
}
