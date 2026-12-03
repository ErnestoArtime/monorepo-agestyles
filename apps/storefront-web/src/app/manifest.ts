import type { MetadataRoute } from "next";

/** Lets the Catálogo be added to the home screen and opened like an app (AG-80). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AgeStyles — Descubre, compara y elige",
    short_name: "AgeStyles",
    description: "Productos de distintas tiendas en un solo lugar, también sin conexión.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f7f4",
    theme_color: "#17283d",
    lang: "es",
    icons: [{ src: "/agestyles-mark.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
