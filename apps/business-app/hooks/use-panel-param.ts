import { useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

/** `useBackCloses` takes its entry away after the window closes; the address waits for it. */
async function ownEntryGone() {
  if (Platform.OS !== "web") return;
  for (let tries = 0; window.history.state?.agWindow && tries < 20; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 50));
}

/**
 * The card open over a list, in the address of the page (AG-304). `close` ends when the address no
 * longer has it, which is when it is safe to go to another page.
 */
export function usePanelParam(key: string) {
  const navigation = useNavigation() as unknown as {
    setParams(params: Record<string, string>): void;
  };
  const value = useLocalSearchParams()[key];
  const said = typeof value === "string" ? value : "";
  const [closing, setClosing] = useState("");
  const turn = useRef(0);
  useEffect(() => {
    if (!said) setClosing("");
  }, [said]);
  return {
    id: said === closing ? "" : said,
    open(id: string) {
      turn.current += 1;
      setClosing("");
      navigation.setParams({ [key]: id });
    },
    async close() {
      const mine = ++turn.current;
      setClosing(said);
      await ownEntryGone();
      // Another one was opened meanwhile.
      if (turn.current === mine) navigation.setParams({ [key]: "" });
    },
  };
}
