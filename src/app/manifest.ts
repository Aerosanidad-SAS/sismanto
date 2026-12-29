import type { MetadataRoute } from "next";

// Necesario para instalar la app en la pantalla de inicio; en iPhone es requisito para recibir notificaciones push.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SISRES",
    short_name: "SISRES",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [{ src: "/brand/aerosanidad.png", sizes: "490x509", type: "image/png", purpose: "any" }],
  };
}
