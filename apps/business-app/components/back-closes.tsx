import { useBackCloses } from "../hooks/use-back-closes";

/** For a window that is not a component of its own: mounted while it is open. */
export function BackCloses({ onBack }: { onBack: () => void }) {
  useBackCloses(onBack);
  return null;
}
