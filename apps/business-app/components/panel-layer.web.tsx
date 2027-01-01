import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The panels open right now, the last one on top. */
const open: HTMLElement[] = [];
const page = () => document.getElementById("root");

/**
 * A side panel at the end of the page, over it but under the sheets and questions it opens (React
 * Native Web puts each `Modal` at the end too, higher). With the browser's own `showModal()` they
 * were painted behind the panel and could not be pressed (AG-301).
 */
export function PanelLayer({ onEscape, children }: { onEscape: () => void; children: ReactNode }) {
  const [host] = useState(() => document.createElement("div"));
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });
  useEffect(() => {
    const before = document.activeElement;
    document.body.appendChild(host);
    open.push(host);
    page()?.setAttribute("inert", "");
    host.querySelector<HTMLElement>("dialog")?.focus();
    const onKey = (event: KeyboardEvent) => {
      // What is over the panel closes first, and it does on its own.
      if (event.key !== "Escape" || event.defaultPrevented || open.at(-1) !== host) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      escape.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(host), 1);
      host.remove();
      if (!open.length) page()?.removeAttribute("inert");
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [host]);
  return createPortal(children, host);
}
