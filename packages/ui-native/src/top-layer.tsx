import React from "react";

/** Native: the content stays where it is (the web version lifts it above dialogs). */
export function TopLayer({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
