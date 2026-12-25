"use client";

import { useEffect } from "react";

/**
 * Hover captions (AG-82 revisión), the same rule as Negocio and Tienda: a control that shows no
 * text of its own (icon buttons such as the cart or the menu) or whose text is cut gets its
 * accessible label as `title`. A `title` written on purpose is never replaced.
 */
const MARK = "data-ag-title";
const SELECTOR = "[aria-label]:is(a,button,img,summary,[role=button],[role=link],[role=img])";

function update(element: HTMLElement) {
  const label = element.getAttribute("aria-label")?.trim();
  const owned = element.hasAttribute(MARK);
  if (element.hasAttribute("title") && !owned) return;
  const text = (element.innerText ?? "").trim();
  const cut = element.scrollWidth > element.clientWidth + 1;
  const wanted = label && (!text || cut) ? label : null;
  if (wanted) {
    if (element.getAttribute("title") !== wanted) element.setAttribute("title", wanted);
    element.setAttribute(MARK, "");
  } else if (owned) {
    element.removeAttribute("title");
    element.removeAttribute(MARK);
  }
}

/** Measures only the control being pointed at or focused: scanning the page blocked it (AG-159). */
export function HoverCaptions() {
  useEffect(() => {
    const caption = (event: Event) => {
      const element = (event.target as Element | null)?.closest?.<HTMLElement>(
        `${SELECTOR}, [${MARK}]`,
      );
      if (element) update(element);
    };
    document.addEventListener("pointerover", caption, { passive: true });
    document.addEventListener("focusin", caption);
    return () => {
      document.removeEventListener("pointerover", caption);
      document.removeEventListener("focusin", caption);
    };
  }, []);
  return null;
}
