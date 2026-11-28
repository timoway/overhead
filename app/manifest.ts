import type { MetadataRoute } from "next";

/** Lets a browser install the site as an app with its own window and icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Overhead",
    short_name: "Overhead",
    description: "A live chart of the aircraft over Florida and the US Southeast.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0f0e1f",
    theme_color: "#0f0e1f",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
