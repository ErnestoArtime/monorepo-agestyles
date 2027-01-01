import { useEffect, useRef } from "react";
import { Platform } from "react-native";

/** After the router has written its own change of address, if opening the window made one. */
const SETTLE = 100;

/**
 * In a browser «Atrás» closes the window on screen, as the system's back does on Android, instead
 * of leaving the page under it (AG-304). The window gets a history entry of the same page, which
 * the router must not see: it is taken away when the window closes, and put back while it stays
 * (`onBack` may only ask whether to close it).
 */
export function useBackCloses(onBack: () => void) {
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const mark = Math.random().toString(36).slice(2);
    const { history } = window;
    // The router knows its entries by this id, and goes on recognising this one.
    let page: unknown;
    const isOurs = () => history.state?.agWindow === mark;
    const push = () => {
      page = history.state?.id;
      history.pushState({ ...history.state, agWindow: mark }, "");
    };
    const onPopState = (event: PopStateEvent) => {
      if (page === undefined || isOurs() || history.state?.id !== page) return;
      event.stopImmediatePropagation();
      push();
      back.current();
    };
    const timer = setTimeout(push, SETTLE);
    // On the way down, before the router's own listener.
    window.addEventListener("popstate", onPopState, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", onPopState, true);
      // If closing it also went to another page, that one is on top now and ours stays below.
      setTimeout(() => {
        if (!isOurs()) return;
        window.addEventListener("popstate", (event) => event.stopImmediatePropagation(), {
          capture: true,
          once: true,
        });
        history.back();
      }, SETTLE);
    };
  }, []);
}
