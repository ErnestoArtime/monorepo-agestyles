import { Platform } from "react-native";

/**
 * Where a list was, per step of the browser's history (AG-304): «Atrás» and a reload come back to
 * the same place. The router gives each step its own id, which also survives a reload.
 */
const KEY = "agestyles.list-positions";
const MAX_KEPT = 30;
type Position = { offset: number; count: number };

const web = Platform.OS === "web" && typeof window !== "undefined";
const stepId = () => (window.history.state as { id?: string } | null)?.id;

// A page just loaded may be a reload; after that, only the browser's own buttons come back to a
// step. A list opened from a link mounts before its step exists and must start at the top.
let returning = web;
if (web) {
  // Captured: the router listens too, and puts the list on screen before the next listener runs.
  window.addEventListener(
    "popstate",
    () => {
      returning = true;
      setTimeout(() => {
        returning = false;
      }, 3000);
    },
    true,
  );
}

function read(): [string, Position][] {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? (saved as [string, Position][]) : [];
  } catch {
    return [];
  }
}

export function returningPosition(): Position | null {
  if (!returning) return null;
  returning = false;
  const id = stepId();
  return read().find(([key]) => key === id)?.[1] ?? null;
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function keepPosition(offset: number, count: number) {
  if (!web) return;
  const id = stepId();
  if (!id) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      const others = read().filter(([key]) => key !== id);
      window.sessionStorage.setItem(
        KEY,
        JSON.stringify([[id, { offset, count }], ...others].slice(0, MAX_KEPT)),
      );
    } catch {
      // Storage blocked: the list only loses its place.
    }
  }, 200);
}
