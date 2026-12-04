import React, { useEffect, useState } from "react";

// The apps that build for the web (Tienda, Negocio) depend on react-dom; this package does not
// declare it, so it is loaded here, in the web-only file, with just the type it needs.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createPortal } = require("react-dom") as {
  createPortal: (children: React.ReactNode, container: Element) => React.ReactPortal;
};

/**
 * Web: renders its content in its own layer at the end of the page, above any dialog (React
 * Native Web puts each `Modal` in a layer of its own), so a message shown while a product sheet
 * is open is seen. The layer lets clicks pass through except on its content.
 */
export function TopLayer({ children }: { children: React.ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const element = document.createElement("div");
    element.setAttribute("data-ag-top-layer", "");
    Object.assign(element.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483000",
      pointerEvents: "none",
    });
    document.body.appendChild(element);
    setHost(element);
    return () => element.remove();
  }, []);
  return host ? createPortal(children, host) : null;
}
