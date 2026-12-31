import type { MetadataRoute } from "next";

// Necesario para instalar la app en la pantalla de inicio; en iPhone es requisito para recibir notificaciones push.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    lang: "es",
    name: "SISMANTO",
    short_name: "SISMANTO",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
