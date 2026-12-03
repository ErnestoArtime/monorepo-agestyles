"use client";

import { useEffect, useState } from "react";

/**
 * AG-80: registers the offline service worker (`public/sw.js`) and tells the buyer when the page
 * on screen is a saved copy. Saved copies are read-only: prices and stock may have changed, and
 * nothing can be added to the cart until the connection returns.
 */
export function OfflineSupport() {
  const [online, setOnline] = useState(true);
  const [cameBack, setCameBack] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const update = () => {
      const now = navigator.onLine;
      setOnline(now);
      if (now) setSavedAt(null);
      else setCameBack(false);
    };
    const back = () => {
      update();
      setCameBack(true);
    };
    const timer = setTimeout(update, 0);
    window.addEventListener("offline", update);
    window.addEventListener("online", back);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("offline", update);
      window.removeEventListener("online", back);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.offline = online ? "false" : "true";
    if (online || location.pathname === "/sin-conexion") return;
    // The saved copy carries the moment it was saved; asking for this same page returns it.
    let active = true;
    fetch(location.pathname + location.search, { headers: { Accept: "text/html" } })
      .then((response) => Number(response.headers.get("x-agestyles-cached-at")))
      .then((stamp) => {
        if (active && Number.isFinite(stamp) && stamp > 0) {
          setSavedAt(
            new Date(stamp).toLocaleString("es-ES", { dateStyle: "long", timeStyle: "short" }),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [online]);

  if (!online) {
    return (
      <p className="offline-banner" role="status">
        Sin conexión. Estás viendo una copia guardada{savedAt ? ` el ${savedAt}` : ""}: los precios
        y las existencias pueden haber cambiado y no se puede agregar al carrito.
      </p>
    );
  }
  if (cameBack) {
    return (
      <p className="offline-banner offline-banner-ok" role="status">
        Conexión recuperada.{" "}
        <button type="button" onClick={() => location.reload()}>
          Actualizar la página
        </button>
      </p>
    );
  }
  return null;
}
