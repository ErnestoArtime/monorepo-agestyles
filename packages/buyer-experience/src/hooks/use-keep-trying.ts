import { keepTrying } from "@agestyles/api-client/keep-trying";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

/**
 * While `failed`, repeats `run` until it answers true: after a while, when the app is opened again
 * and, in a browser, as soon as the connection is back.
 */
export function useKeepTrying(failed: boolean, run: () => Promise<boolean>) {
  useEffect(() => {
    if (!failed) return;
    const stop = keepTrying(run);
    const again = () => void run().catch(() => false);
    const opened = AppState.addEventListener("change", (state) => {
      if (state === "active") again();
    });
    const web = Platform.OS === "web" && typeof window !== "undefined";
    if (web) window.addEventListener("online", again);
    return () => {
      stop();
      opened.remove();
      if (web) window.removeEventListener("online", again);
    };
  }, [failed, run]);
}
