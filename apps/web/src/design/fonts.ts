import {
  Hanken_Grotesk,
  IBM_Plex_Mono,
  Libre_Caslon_Display,
  Libre_Caslon_Text,
  Noto_Serif_Devanagari,
} from "next/font/google";

// Self-hosted at build time by next/font: no browser requests to Google.
// Roles follow docs/DESIGN.md §2.

/** Headings and the wordmark. */
export const caslonDisplay = Libre_Caslon_Display({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-caslon-display",
  display: "swap",
});

/** The librarian's voice (italic) and long-form reading text. */
export const caslonText = Libre_Caslon_Text({
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-caslon-text",
  display: "swap",
});

/** Interface. */
export const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});

/** Call numbers, ISBN, accession numbers, stamps. */
export const plexMono = IBM_Plex_Mono({
  weight: ["400", "600", "700"],
  subsets: ["latin"],
  variable: "--font-plex-mono",
  display: "swap",
});

/**
 * Hindi. Not preloaded: the generated @font-face carries a Devanagari
 * unicode-range, so browsers fetch it only when Devanagari text renders.
 */
export const devanagari = Noto_Serif_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
});

export const fontVariables = [
  caslonDisplay.variable,
  caslonText.variable,
  hanken.variable,
  plexMono.variable,
  devanagari.variable,
].join(" ");
