import type { Metadata } from "next";
import { SavedStores } from "@/components/saved-stores";

export const metadata: Metadata = {
  title: "Sin conexión",
  robots: { index: false, follow: false },
};

/** What the offline service worker shows for a page that was never saved (AG-80). */
export default function OfflinePage() {
  return (
    <main className="comparison-page">
      <section className="wrap comparison-content">
        <div className="comparison-heading">
          <p className="eyebrow">AGESTYLES · SIN CONEXIÓN</p>
          <h1>No hay conexión</h1>
          <p>
            Esta página no está guardada en tu dispositivo. Cuando vuelva internet podrás verla;
            mientras tanto puedes abrir las tiendas que guardaste.
          </p>
        </div>
        <SavedStores />
      </section>
    </main>
  );
}
