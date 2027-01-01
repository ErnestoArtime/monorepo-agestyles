import { useDialog } from "@agestyles/ui-native";
import { useCallback } from "react";

/** Closing a window, by its cross or with Escape, asks first when something is written (AG-304). */
export function useDiscard() {
  const dialog = useDialog();
  return useCallback(
    async (written: boolean, close: () => void) => {
      if (
        !written ||
        (await dialog.confirm({
          title: "¿Descartar los cambios?",
          message: "Lo que has escrito no se guardará.",
          confirmLabel: "Descartar",
          cancelLabel: "Seguir editando",
        }))
      )
        close();
    },
    [dialog],
  );
}
