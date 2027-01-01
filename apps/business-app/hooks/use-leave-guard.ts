import { useDialog } from "@agestyles/ui-native";
import { useIsFocused, usePreventRemove } from "@react-navigation/native";
import { useNavigation } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";

type Guard = { discarded: boolean };
/** The page on screen with something written and not saved, if any. */
let current: Guard | null = null;

const ask = (dialog: ReturnType<typeof useDialog>) =>
  dialog.confirm({
    tone: "warning",
    title: "¿Salir sin guardar?",
    message: "Los cambios de esta pantalla todavía no están guardados.",
    confirmLabel: "Salir sin guardar",
    cancelLabel: "Seguir editando",
    highlightCancel: true,
  });

/** Reloading or closing the tab asks too, in the browser's own words (AG-304). */
export function useUnloadGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty || Platform.OS !== "web") return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);
}

/**
 * Asks before leaving a page with unsaved changes, by the back action or by the menu (AG-209):
 * going to another section threw them away without a word.
 */
export function useLeaveGuard(dirty: boolean) {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const dialog = useDialog();
  const [guard] = useState<Guard>(() => ({ discarded: false }));
  useUnloadGuard(dirty);

  useEffect(() => {
    if (!dirty || !focused) return;
    guard.discarded = false;
    current = guard;
    return () => {
      if (current === guard) current = null;
    };
  }, [dirty, focused, guard]);

  usePreventRemove(dirty, ({ data }) => {
    // Already asked by the menu.
    if (guard.discarded) return navigation.dispatch(data.action);
    void ask(dialog).then((accepted) => {
      if (!accepted) return;
      guard.discarded = true;
      navigation.dispatch(data.action);
    });
  });
}

/** For what navigates from outside the page (the menu): true when it may go on. */
export function useLeavePage() {
  const dialog = useDialog();
  return useCallback(async () => {
    const guard = current;
    if (!guard || guard.discarded) return true;
    const accepted = await ask(dialog);
    if (accepted) guard.discarded = true;
    return accepted;
  }, [dialog]);
}
