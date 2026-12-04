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

export function HoverCaptions() {
  useEffect(() => {
    let frame = 0;
    const scan = () => {
      frame = 0;
      // Also the ones captioned before: their label may be gone (an expanded menu shows text).
      document.querySelectorAll<HTMLElement>(`${SELECTOR}, [${MARK}]`).forEach(update);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(scan);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-label"],
      characterData: true,
    });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
