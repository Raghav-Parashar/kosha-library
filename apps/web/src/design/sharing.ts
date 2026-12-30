// How a link to Kosha looks when it is shared. A page that sets its own openGraph replaces the
// layout's whole, so it spreads this first. The picture is the cover: public/share.jpg.
import type { Metadata } from "next";

export const SHARED = {
  type: "website",
  siteName: "Kosha Library",
  locale: "en_IN",
  images: [
    {
      url: "/share.jpg",
      width: 1200,
      height: 630,
      alt: "The cover of Kosha: a teal clothbound book with a gilt K",
    },
  ],
} satisfies Metadata["openGraph"];
