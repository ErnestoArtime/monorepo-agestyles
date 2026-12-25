import { useEffect } from "react";
import { Platform } from "react-native";

/**
 * Hover captions on the web (AG-82 revisión). React Native Web does not pass `title` to the
 * page, but every control already has an accessible label: this copies it to `title` when the
 * element shows no text of its own (icon buttons, the collapsed side menu, images) or when its
 * text is cut, so a mouse user sees what it is. Elements whose text is fully visible keep no
 * caption, and a `title` set on purpose is never replaced. Native apps are untouched.
 */
const MARK = "data-ag-title";
const SELECTOR =
  "[aria-label]:is(a,button,img,[role=button],[role=link],[role=img],[role=switch],[role=tab],[role=checkbox],[role=radio],[role=menuitem])";

function update(element: HTMLElement) {
  const label = element.getAttribute("aria-label")?.trim();
  const owned = element.hasAttribute(MARK);
  if (element.hasAttribute("title") && !owned) return;
  const text = (element.innerText ?? "").trim();
  const cut = element.scrollWidth > element.clientWidth + 1;
  const wanted =
    label && (!text || cut || (text.length < 3 && label.length > text.length)) ? label : null;
  if (wanted) {
    if (element.getAttribute("title") !== wanted) element.setAttribute("title", wanted);
    element.setAttribute(MARK, "");
  } else if (owned) {
    element.removeAttribute("title");
    element.removeAttribute(MARK);
  }
}

let installed = false;

export function useWebTooltips() {
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined" || installed) return;
    installed = true;
    // Only the control being pointed at or focused is measured: scanning the whole page after
    // every change blocked it for seconds on a phone (AG-159).
    const caption = (event: Event) => {
      const element = (event.target as Element | null)?.closest?.<HTMLElement>(
        `${SELECTOR}, [${MARK}]`,
      );
      if (element) update(element);
    };
    document.addEventListener("pointerover", caption, { passive: true });
    document.addEventListener("focusin", caption);
    return () => {
      installed = false;
      document.removeEventListener("pointerover", caption);
      document.removeEventListener("focusin", caption);
    };
  }, []);
}
