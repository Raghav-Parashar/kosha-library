import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { PageChrome } from "@/components/chrome/PageChrome";
import { fontVariables } from "@/design/fonts";
import { motionCssVars } from "@/design/motion";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Kosha Library", template: "%s · Kosha Library" },
  description:
    "A library you can feel: search, borrow and ask, in a library that opens like a book.",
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
