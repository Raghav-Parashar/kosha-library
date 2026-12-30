import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { PageChrome } from "@/components/chrome/PageChrome";
import { fontVariables } from "@/design/fonts";
import { motionCssVars } from "@/design/motion";
import { SHARED } from "@/design/sharing";
import { readConfig } from "@/server/config";
import "./globals.css";

const DESCRIPTION =
  "A library you can feel: search, borrow and ask, in a library that opens like a book.";

export const metadata: Metadata = {
  // Shared links need whole addresses. Read while building; Vercel supplies the site's own.
  metadataBase: new URL(readConfig().baseURL),
  title: { default: "Kosha Library", template: "%s · Kosha Library" },
  description: DESCRIPTION,
  openGraph: { ...SHARED, title: "Kosha Library", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F3EBDD" },
    { media: "(prefers-color-scheme: dark)", color: "#15130F" },
  ],
};

export default function RootLayout({ children, modal }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={fontVariables}
      style={motionCssVars() as CSSProperties}
    >
      <body>
        <PageChrome />
        {children}
        {modal}
      </body>
    </html>
  );
}
