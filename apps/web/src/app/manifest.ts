import type { MetadataRoute } from "next";

/** Lets a phone keep the library on its home screen (the scanner and My shelf are made for it). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Kosha Library",
    short_name: "Kosha",
    description: "Search, borrow and ask, in a library that opens like a book.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F3EBDD",
    theme_color: "#123F3D",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "My shelf", url: "/shelf" },
      { name: "Ask Kosha", url: "/ask" },
    ],
  };
}
