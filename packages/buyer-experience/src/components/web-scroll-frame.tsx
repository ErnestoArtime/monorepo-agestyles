import { Icon } from "@agestyles/icons";
import { usePathname } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useResponsive } from "../hooks/use-responsive";

const styles = `
.ag-back-top {
  position:absolute; width:46px; height:46px; border-radius:50%;
  display:grid; place-items:center; padding:0; cursor:pointer;
  border:1px solid rgba(255,255,255,.35);
  box-shadow:0 4px 16px rgba(10,25,48,.22),0 1px 3px rgba(10,25,48,.16);
  opacity:0; visibility:hidden; transform:translateY(8px) scale(.94);
  transition:opacity .18s, transform .24s cubic-bezier(.2,.8,.2,1), visibility .18s;
}
.ag-back-top[data-visible=true] {opacity:1;visibility:visible;transform:none}
.ag-back-top:focus-visible {outline:3px solid currentColor;outline-offset:3px}
@media (hover:hover) { .ag-back-top[data-visible=true]:hover {transform:translateY(-3px)} }
.ag-back-top[data-visible=true]:active {transform:scale(.94)}
@media (prefers-reduced-motion:reduce) {
  .ag-back-top {transition:none;transform:none!important}
}
`;

export function WebScrollFrame({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== "web") return <>{children}</>;
  return <BrowserFrame>{children}</BrowserFrame>;
}

function BrowserFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const colors = Colors[useColorScheme() ?? "light"];
  const { isWideWeb } = useResponsive();
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const chat = process.env.EXPO_PUBLIC_BUYER_CHAT_ENABLED === "true";
  const tabs = isWideWeb ? 0 : fontScale >= 1.2 ? 76 : 68;
  const frame = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const root = frame.current;
    if (!root) return;
    // Expo scrolls individual lists instead of the window. Ignore horizontal rails.
    function sync(node: HTMLElement) {
      target.current = node;
      setVisible(node.scrollTop > Math.min(480, node.clientHeight * 0.65));
    }
    function onScroll(event: Event) {
      const node = event.target;
      if (
        !(node instanceof HTMLElement) ||
        node.clientHeight < root!.clientHeight * 0.45 ||
        node.scrollHeight <= node.clientHeight
      )
        return;
      sync(node);
    }
    const restore = () => {
      target.current = null;
      setVisible(false);
      const rect = root.getBoundingClientRect();
      let node = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      while (node instanceof HTMLElement && root.contains(node)) {
        if (node.scrollTop > 0 && node.clientHeight >= root.clientHeight * 0.45) {
          sync(node);
          break;
        }
        node = node.parentElement;
      }
    };
    const raf = requestAnimationFrame(restore);
    root.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", restore);
    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", restore);
    };
  }, [path]);

  return (
    <div
      ref={frame}
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        position: "relative",
      }}
    >
      <style>{styles}</style>
      {children}
      <button
        type="button"
        className="ag-back-top"
        data-visible={visible}
        tabIndex={visible ? 0 : -1}
        aria-hidden={!visible}
        aria-label="Volver arriba"
        title="Volver arriba"
        style={{
          background: colors.tint,
          color: colors.tint,
          right: insets.right + (isWideWeb ? 24 : 16),
          bottom: insets.bottom + tabs + (isWideWeb ? 24 : 14) + (chat ? 64 : 0),
        }}
        onClick={() => {
          const node = target.current;
          if (!node) return;
          node.focus({ preventScroll: true });
          // React Native Web overrides scrollTo with its own animated API.
          (Element.prototype.scrollTo as (this: Element, options: ScrollToOptions) => void).call(
            node,
            {
              top: 0,
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "instant"
                : "smooth",
            },
          );
        }}
      >
        <Icon name="chevronUp" size={24} color={colors.onTint} />
      </button>
    </div>
  );
}
