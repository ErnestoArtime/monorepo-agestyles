import type { ReactNode } from "react";

/** Native: panels are sheets or full screens of their own (the web version is `.web.tsx`). */
export function PanelLayer({ children }: { onEscape: () => void; children: ReactNode }) {
  return <>{children}</>;
}
