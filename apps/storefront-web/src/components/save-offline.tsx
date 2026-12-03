"use client";

import { useEffect, useState } from "react";

type Props = {
  /** Paths of the pages to keep: the store and its products. */
  pages: string[];
  /** Pictures of those products. */
  images: string[];
  label: string;
};

type State = "idle" | "saving" | "saved" | "error";

/**
 * «Guardar para ver sin conexión» (AG-80): asks the service worker to keep this store's page, its
 * products and their pictures. It only appears where a service worker can work.
 */
export function SaveOffline({ pages, images, label }: Props) {
  const [supported, setSupported] = useState(false);
  const [state, setState] = useState<State>("idle");
  const [result, setResult] = useState<{ pages: number; images: number } | null>(null);

  useEffect(() => {
    const timer = setTimeout(
      () => setSupported(process.env.NODE_ENV === "production" && "serviceWorker" in navigator),
      0,
    );
    return () => clearTimeout(timer);
  }, []);

  if (!supported) return null;

  async function save() {
    setState("saving");
    try {
      const registration = await navigator.serviceWorker.ready;
      const worker = registration.active;
      if (!worker) throw new Error("no worker");
      const done = new Promise<{ pages: number; images: number }>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("timeout")), 120_000);
        const listener = (event: MessageEvent) => {
          if (event.data?.type !== "saved") return;
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener("message", listener);
          resolve(event.data);
        };
        navigator.serviceWorker.addEventListener("message", listener);
      });
      worker.postMessage({ type: "save", pages, images });
      const saved = await done;
      setResult(saved);
      setState(saved.pages > 0 ? "saved" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="save-offline">
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => void save()}
        disabled={state === "saving"}
      >
        {state === "saving" ? "Guardando…" : state === "saved" ? "Guardar de nuevo" : label}
      </button>
      <p role="status" aria-live="polite">
        {state === "saved" && result
          ? `Guardado: la tienda y ${Math.max(0, result.pages - 1)} productos. Podrás verlos sin conexión durante 14 días.`
          : null}
        {state === "error" ? "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo." : null}
        {state === "idle"
          ? "Guarda esta tienda en tu dispositivo para verla aunque no tengas internet."
          : null}
      </p>
    </div>
  );
}
